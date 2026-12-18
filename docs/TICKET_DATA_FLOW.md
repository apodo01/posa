# Ticket Data Flow — Intended Chronology & Technical Specification

> **Purpose:** This document is the canonical reminder of how ticket data is *supposed* to flow through the system. Any future implementation or enhancement MUST be checked against this spec first. If the code diverges, the code is wrong — not this document — unless this document is explicitly updated.

---

## 1. Chronology (intended order of operations)

```
┌─────────────────────────────────────────────────────────────────────┐
│ 1. AUTH                                                          │
│    User / Admin logs in with code + PIN.                            │
│    - Code `001`  → role = admin (sees all users' tickets)           │
│    - Code `002+` → role = user  (sees only own tickets)             │
│    Session (role, code, active PIN) lives in memory only.           │
└──────────────────────────────┬──────────────────────────────────────┘
                               ▼
┌─────────────────────────────────────────────────────────────────────┐
│ 2. TICKET ACQUISITION                                             │
│    Tickets enter/leave the system by either:                       │
│    a) Created locally (POS entry table → createTicket)              │
│    b) Fetched from Supabase for a code + date (admin pull,          │
│       per-user history restore)                                     │
│    c) Modified locally (edit existing ticket → updateTicket)        │
│    d) Deleted locally (deleteTicket)                                │
│    Every ticket carries its owner `code`.                           │
└──────────────────────────────┬──────────────────────────────────────┘
                               ▼
┌─────────────────────────────────────────────────────────────────────┐
│ 3. LOCAL-FIRST STORAGE                                            │
│    Tickets are ALWAYS written to local SQLite (tickets.db) FIRST,   │
│    before any cloud operation. Local DB is the source of truth      │
│    for reads.                                                       │
└──────────────────────────────┬──────────────────────────────────────┘
                               ▼
┌─────────────────────────────────────────────────────────────────────┐
│ 4. CLOUD SYNC (best-effort, never blocking)                       │
│    After local write, the ticket is pushed to Supabase:             │
│    - Online  → direct edge-function call (`sync-tickets`)           │
│    - Offline / failure → op is queued, retried on next sync         │
│    Queue must be efficient: no full-queue rewrites per operation.   │
└──────────────────────────────┬──────────────────────────────────────┘
                               ▼
┌─────────────────────────────────────────────────────────────────────┐
│ 5. PRICE DISTRIBUTION (per date, per code)                        │
│    For a selected date, distribute ONLY the numbers+prices          │
│    belonging to the active code.                                    │
│    - Input:  local tickets filtered by `code` + `date`              │
│    - Output: denomination sheets (2, 2.5, 3, 3.5, 4, 5, 10, 20, 50) │
│    - Purely derived data — never stored as source of truth          │
└──────────────────────────────┬──────────────────────────────────────┘
                               ▼
┌─────────────────────────────────────────────────────────────────────┐
│ 6. DAILY LISTS                                                     │
│    Daily lists are DERIVED from local tickets.                      │
│    - Any ticket added    → affected date's list updates             │
│    - Any ticket removed  → affected date's list updates             │
│    - Any ticket edited   → affected date's list updates             │
│    Lists must be recomputed from tickets, not patched incrementally │
│    in a way that can drift.                                         │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 2. Technical Specification

### 2.1 Auth & scoping

| Role  | Code    | Ticket visibility            |
|-------|---------|------------------------------|
| Admin | `001`   | All users' tickets           |
| User  | `00X`   | Only tickets with own `code` |

> **Decision (2026-12-17):** a dedicated admin dashboard showing all users' activity is a **future feature**. For now each user (including admin `001`) fetches/views only their own tickets. The repository already supports admin fetching any `code`; only the UI picker is missing — add it when the admin dashboard is built. Until then, treat admin's local ticket set as "tickets created on this device" and do not assume it contains other users' tickets.

- Scoping is enforced **server-side** in the `sync-tickets` edge function AND locally in repository queries (`WHERE code = ?` unless admin).
- A user may never read/write another user's tickets. Admin `001` may fetch tickets for a specific `ticketCode`.

### 2.2 Storage layers

| Layer      | Technology        | Role                                  |
|------------|-------------------|---------------------------------------|
| Local      | `expo-sqlite`     | Source of truth for reads; offline OK |
| Queue      | `AsyncStorage`    | Pending cloud ops (create/update/del) |
| Cloud      | Supabase Postgres | Sync target via `sync-tickets` fn     |
| Auth       | `expo-secure-store` | PINs, device id, cached users       |

### 2.3 Write path (create / update / delete)

1. Validate ticket (`isValidTicket`).
2. Stamp `code` from session (never trust client-supplied code for non-admin).
3. Write to SQLite (`INSERT` / `UPDATE` / `DELETE`).
4. Emit repository event → UI updates immediately.
5. Enqueue sync op.
6. If online → push to Supabase; on success dequeue. On failure → keep queued for retry.

**Invariant:** the UI must never wait on Supabase. Local write completes first; cloud sync is always asynchronous and retried.

> **Known limitation (accepted 2026-12-17):** tickets created while offline are invisible to Supabase until the device reconnects AND a sync trigger fires — the 5-min interval (foreground only; OS suspends timers in background) or next app launch. For the planned admin monitoring dashboard this means "missing" tickets may just be pending on a device. Mitigations for that feature: surface per-user pending-sync status (`getSyncStatus()` exists), or route ticket events through the always-on WS/Socket.IO relay which writes to Supabase server-side.

### 2.4 Read path

- All list/history views read from **local SQLite only**.
- Supabase fetches happen only on explicit actions (initial restore, admin "fetch tickets for user/date", manual refresh) — never implicitly on every page open.
- After a cloud fetch, results are merged into SQLite, then the UI re-reads locally.

### 2.5 Price distribution rules

- Grouped **per date** and **per code** — a date's distribution contains only that code's tickets.
- Denominations: `2, 2.5, 3, 3.5, 4, 5, 10, 20, 50` DH.
- Each ticket item's price is split into denomination "coins"; parity rule: integer-DH totals avoid 0.5 coins.
- Winning number lookup is per-date; payout computed against it.
- Distribution is **recomputed from scratch** whenever the underlying ticket set changes (add / remove / edit / date change).

#### 2.5.1 Coin identity — the duplicate number/price problem

Two different tickets may legitimately contain the **same number and same price**. Therefore:

- Every split "coin" entry MUST carry its source identity: `ticketId` + item index (or an equivalent unique item key). `number` + `price` alone is **NOT** a valid identity.
- Removal of a ticket must remove exactly the coins that ticket produced — identified by `ticketId`, never by matching `number`/`price` values. A value-based removal would delete coins belonging to a different ticket that happens to share the same number/price.
- The safe default is **recompute-from-source**: rebuild the date+code distribution from the current ticket set after any add/remove/edit. Incremental add/remove of coins is only acceptable if every coin is keyed by `ticketId`+item and the removed ticket's full coin set can be enumerated deterministically (same split algorithm, same inputs → same coins).
- Edge cases that MUST be handled:
  - Ticket deleted → all its coins removed; identical coins from other tickets untouched.
  - Ticket edited (numbers/prices changed) → treated as remove-old + add-new; the old item's coins must not linger.
  - Ticket moved to a different date (edit of `date`) → coins must leave the old date's distribution and enter the new one.
  - Split algorithm change → all persisted distributions/lists for affected dates must be rebuilt, since old coins may no longer match what the new algorithm produces.

#### 2.5.2 Modify (edit) semantics

An edit is an atomic "remove old + add new" at the distribution level. The recompute trigger must know BOTH states:

| Field changed | Distribution impact |
|---------------|---------------------|
| `numbers` / `prices` / `items` | Recompute the ticket's date+code (old coins gone, new coins in) |
| `date` | Recompute **both** old date and new date, for the ticket's code |
| `code` (owner change) | Recompute the date under **both** old and new codes |
| `total` only | Recompute date+code (totals feed sheet sums) |
| `time` / `userName` / `phone` | Display-only — no distribution recompute needed, but list rows must refresh |

Rules:

- The repository MUST emit enough information on `'update'` events for consumers to know the previous `date`/`code` (or consumers must diff against prior state). If the event only carries the new ticket, a date-or-code-changing edit can leave stale coins in the old date/code distribution.
- Recompute must use the **post-write** SQLite state — never the pre-edit in-memory copy.
- Edit while offline: same rules — local update first, cloud `'update'` op queued; the queued payload must contain the full new ticket so the cloud converges to the same state the local distribution was built from.

### 2.6 Daily lists consistency

- Daily list = f(local tickets for that date+code). It is a **pure function** of ticket state.
- Therefore: ticket add/remove/edit ⇒ **recompute** the affected date's distribution and list.
- Recompute scope: only dates whose ticket set actually changed (the ticket's old date AND new date, if the date was edited). Other dates are unaffected.
- No separate "daily list" store may become authoritative; if one exists it is a cache and must be invalidated/rebuilt on ticket changes.
- Recompute must run **after** the local SQLite write commits and the repository event fires — never before, and never from stale in-memory state.
- If a persisted daily-list cache exists, its invalidation key must include `(date, code)` so one user's ticket change cannot trigger or corrupt another user's list.

---

## 3. Current implementation vs. spec (gap audit)

| # | Spec requirement | Current state | Gap |
|---|------------------|---------------|-----|
| 1 | Local-first writes | ✅ `createTicket`/`updateTicket`/`deleteTicket` write SQLite first | OK |
| 2 | Cloud sync non-blocking | ⚠️ Mostly async, BUT `syncWithCloud` re-enqueues a `'create'` op for **every** local ticket each cycle and processes ops sequentially with one edge call each | Perf/design flaw — queue grows to N ops, retried forever |
| 3 | Efficient queue | ❌ `SyncQueue.addToQueue`/`removeFromQueue` rewrite the **entire queue JSON** to AsyncStorage per op → O(n²) | Must batch/debounce or store per-key |
| 4 | Reads local-only | ✅ `getAllTickets` reads SQLite | OK |
| 5 | No implicit cloud fetch on page open | ✅ Page open does not fetch Supabase | OK |
| 6 | Fetch-by-code+date merge | ⚠️ `fetchAndStoreTicketsByCode` works but stores each ticket via full `createTicket` path (extra existence check + queue write + possible cloud re-push per ticket) | Should bulk-insert without re-queueing already-cloud tickets |
| 7 | Distribution per date+code, derived | ⚠️ `PriceDistribution` filters `code`+date correctly, but recomputes via expensive BFS per item and re-runs on every `winningNumber`/`loading` change; also writes result back to cloud queue each recompute | Correctness OK; needs memoization + write debouncing |
| 8 | Lists recompute on ticket add/remove/edit | ⚠️ Repository emits events and `useTickets` updates state; `PriceDistribution` fully recomputes per selected date so stale coins can't persist **while mounted** — BUT the `'update'` event carries only the NEW ticket, no previous `date`/`code`, so consumers cannot know which other date/code distributions were affected by an edit | Safe today only because recompute is full-per-date; any future incremental/persisted-list logic MUST have previous-state info (see §2.5.2) |
| 8b | Coin identity on removal | ✅ `TicketNumber` entries carry `ticketId` (see `printUtils`/`splitPrice`) — duplicates by number+price are distinguishable | OK today; MUST be preserved — never key removals by number+price |
| 9 | Admin sees all / user sees own | ⚠️ Local `getAllTickets` filters by `session.code` unless `role==='admin'`; admin local DB may not contain all users' tickets (cloud sync for admin skips full sync) | Admin list may be incomplete locally — needs explicit per-user fetch |
| 10 | Virtualized lists | ❌ `history.tsx` uses `ScrollView`+`map` — all tickets mount at once | Use `FlatList` |

---

## 4. Rules for future work

1. **Never** make a screen fetch tickets from Supabase on mount/focus unless it is an explicit user action (refresh, restore, admin fetch).
2. **Never** write to Supabase synchronously in the ticket create/update/delete path — local write first, cloud second, queued on failure.
3. Any change to tickets (add/edit/delete) MUST trigger recomputation of the affected date+code distributions and any persisted daily-list cache — scoped to the ticket's old AND new date when the date itself was edited.
4. Keep per-code scoping enforced in both local queries and the edge function.
5. Distribution/daily-list entries MUST be keyed by `ticketId`+item identity. NEVER remove or match coins by `number`+`price` — different tickets can share identical numbers and prices, and a value-based match will corrupt the wrong ticket's entries.
6. Prefer recompute-from-source over incremental coin add/remove. If incremental updates are ever implemented, they must enumerate the removed ticket's exact coin set via the same deterministic split algorithm.
7. Before adding a new sync mechanism, check it against §3 — do not add another full-table scan, full-queue rewrite, or per-ticket sequential network call.
8. When this spec and the code disagree, update this file only after the intended behavior is confirmed — do not silently "fix" the doc to match buggy code.
