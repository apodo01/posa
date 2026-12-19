# Ticket Data Flow — Step-by-Step Implementation Plan

> Companion to `docs/TICKET_DATA_FLOW.md` (the spec). This file is the ordered checklist for bringing the code in line with the spec and fixing the performance problems found in the gap audit. Execute phases in order; do not skip verification steps.

**Golden rule:** local SQLite stays the source of truth. No phase may introduce a Supabase fetch on page load or a synchronous cloud write in the ticket mutation path.

## Status overview (updated 2026-12-19)

The phases below record the December 17 work. The December 19 follow-up supersedes earlier descriptions of sync acknowledgments, deletion handling and distribution caching.

| Phase | Status | Notes |
|-------|--------|-------|
| 0 — Baseline | 🟡 Partial | 0.2 done (storm confirmed: 28 pending ops, sequential creates, ~2 s init). 0.3 done (28 tickets total; all `code=001` locally — per-user breakdown still unknown for other users). 0.1 deferred by user. |
| 1 — Sync storm | ✅ Done & verified | `pendingOperations: 0`, `isSynced: true` confirmed on device 2026-12-17. Catch-up batch drained; steady-state cycles produce no edge calls. |
| 2 — Fetch merge path | ✅ Code done | Awaiting on-device verification (fetch by code+date should show one `'load'` refresh, no per-ticket `[CloudSync] Creating` logs). |
| 3 — Event payload | ✅ Code done | Awaiting unit test (Phase 6.1 covers it). |
| 4 — Render perf | ✅ Code done | Awaiting on-device feel check (open history + consulting list, scroll smoothness). |
| 5 — Conformance sweep | ✅ Done | 5.1 decided: per-user fetch only until admin dashboard exists. 5.2/5.3/5.4 verified clean. |
| 6 — Tests & regression | 🟡 Follow-up | 44 tests passed on December 19. Live-device verification of the follow-up remains pending. |

---

## Phase 0 — Baseline (do first, ~no code risk)

- [ ] 0.1 Confirm `docs/TICKET_DATA_FLOW.md` matches intended behavior with the team (especially §2.5.2 edit semantics and §2.6 lazy-recompute rule). **DEFERRED — user decision.**
- [x] 0.2 Reproduce the slowness — DONE. Evidence: `pendingOperations: 28` (= all local tickets re-enqueued as `'create'`), sequential `[CloudSync] Creating ticket ...` calls, ~2 s spinner on repo init (legacy AsyncStorage migration read).
- [x] 0.3 Count tickets — DONE: 28 total (17 local + 11 fetched). All observed tickets have `code: "001"` (admin's own). Per-user counts for codes 002+ still unknown.

**Exit criteria:** MET — N=28 known, sync storm confirmed in logs. Slowness is currently tolerable at this size; fixes are preventive scaling work.

---

## Phase 1 — Stop the sync storm (highest impact, lowest risk) ✅ IMPLEMENTED

**Problem:** `syncWithCloud` enqueues a `'create'` op for every local ticket every cycle, then pushes each one sequentially; `SyncQueue` rewrites the whole queue JSON to AsyncStorage per op.

- [x] 1.1 `synced` flag column added to `tickets` table (`ALTER TABLE` migration + default in `CREATE TABLE`); `syncWithCloud` now enqueues only `WHERE synced = 0` rows. Also added missing `code`/`date` indexes.
- [x] 1.2 `markTicketSynced()` sets `synced = 1` after successful cloud push (queue path + immediate-sync path); `updateTicket` resets `synced = 0` on local edit.
- [x] 1.3 `SyncQueue.saveQueue` → debounced `scheduleSave()` (250 ms) + `flushQueue()`; queue writes coalesce during batch processing.
- [x] 1.4 Queue processed with `MAX_CONCURRENT_SYNCS = 3` workers; single `CloudSync.isOnline()` per cycle.
- [x] 1.5 Interval still calls `syncWithCloud` every 5 min, but it now only drains pending ops + dirty rows — no full-table re-enqueue. Per-op `isOnline()` removed.

**Verification (manual, on device):**
- [x] First launch after update: ONE catch-up push of the 28 existing tickets, then `pendingOperations: 0` — CONFIRMED (`isSynced: true`).
- [x] Subsequent cycles with no changes: queue stays empty — CONFIRMED (`pendingOperations: 0` on sync status update).
- [ ] Create ticket offline → 1 queued op → exactly 1 edge call on reconnect. *(still to verify)*

**December 19 follow-up:** Sync cycles are serialized. Acknowledgments remove only the operation sent. SQLite dirty state and deletion markers support recovery if the queue snapshot was not saved. Deletion markers remain after acknowledgment to prevent stale fetch responses from restoring deleted tickets.

---

## Phase 2 — Fix cloud-fetch merge path ✅ IMPLEMENTED

**Problem:** `fetchAndStoreTicketsByCode` stores each fetched ticket via full `createTicket` (extra existence check + queue write + possible cloud re-push per ticket).

- [x] 2.1 `upsertTicketsFromCloud(tickets[])` added — bulk `INSERT OR REPLACE` inside `db.withTransactionAsync`, emits a single `'load'` event, no sync-queue ops.
- [x] 2.2 Upserted rows are written with `synced = 1` — Phase 1's sync loop will never re-push cloud-originated tickets.
- [x] 2.3 Both `fetchAndStoreTicketsByCode` and `syncAllTicketsFromCloud` now use it (per-row `db.runAsync` loop removed).
- [x] 2.4 (added during implementation) Dirty-local guard: tickets with `synced = 0` are skipped during cloud upsert so a pending local edit can't be clobbered by an older cloud copy.

**Expected behavior:** one fetch, one DB transaction and one UI refresh event. On-device verification remains pending.

---

## Phase 3 — Event payload correctness ✅ IMPLEMENTED

**Problem:** `'update'` events carry only the new ticket — no previous `date`/`code`.

- [x] 3.1 `TicketPreviousLocation { date, code }` added; `updateTicket` captures `existingTicket.date`/`.code` before overwrite and emits them as the third listener arg.
- [x] 3.2 `TicketEventListener` signature extended with optional `previous` param — backward compatible (existing 2-arg listeners like `useTickets` still compile and work unchanged).
- [x] 3.3 Comment added at `emitEvent` documenting that listeners must not assume previous state is unavailable.

**Verification:** edit a ticket's date → event payload shows old and new date; unit test asserts it (tracked under 6.1).

---

## Phase 4 — Render performance on ticket-heavy screens ✅ IMPLEMENTED

- [x] 4.1 `history.tsx`: `ScrollView`+`map` → `FlatList` with `keyExtractor`, `ListEmptyComponent`, same refresh control.
- [x] 4.2 `PriceDistribution`: `ticketsById` `Map` via `useMemo`; render loop uses `.get()` (was O(items × tickets) `find`).
- [x] 4.3 Per-ticket/date `console.log` debug lines removed from the filter + distribution paths.
- [x] 4.4 Distribution computation uses `useMemo`. The December 19 follow-up removed the separate distribution queue and fallback. `ticketsForDate` is also memoized.
- [x] 4.5 `splitPrice` BFS extracted to `splitPriceValues` with a module-level `SPLIT_CACHE` (`Map<price, denominations[]>`) — each distinct price computed once.

**Verification:** profile with ~500 tickets — list scrolls smoothly, distribution computes once per data change, not per render.

---

## Phase 5 — Spec conformance checks ✅ DONE (audit)

- [x] 5.1 Admin flow — **DECIDED (2026-12-17):** each user fetches only their own tickets for now; admin dashboard is a future feature. Spec §2.1 updated. When the dashboard is built, add a code picker to the fetch UI (repository already supports admin fetching any `code`).
- [x] 5.2 No bypass write paths — all ticket SQL (`INSERT`/`UPDATE`/`DELETE`/`SELECT`) is confined to `data/ticketRepository.ts`. AsyncStorage `'tickets'` is read only by the one-time `migrateTickets` (read-only migration).
- [x] 5.3 Delete flows — only path is `history.tsx` → `TicketDisplay.onDelete` → `useTickets.deleteTicket` → `ticketRepository.deleteTicket` (SQLite delete + `'delete'` event + queue op + cloud delete). No bypass deletes found.
- [x] 5.4 The December 19 follow-up removed the persisted distribution fallback. Daily lists are derived from local tickets.

---

## Phase 6 — Tests & regression

- [x] 6.1 Unit test: `updateTicket` changing `date` emits event with previous date — `__tests__/ticketRepository.test.ts` ("emits previous date/code on update events").
- [~] 6.2 Identical number+price deletion — covered **by design** (recompute-from-source + `ticketId`-keyed coins, spec §2.5.1); no direct unit test since `splitPriceValues` is component-internal. The dirty-guard upsert test covers the closest data-loss risk.
- [x] 6.3 Unit test: sync cycle with all-synced tickets performs zero edge calls — same file ("performs zero cloud calls on a sync cycle when all tickets are synced"). Plus "marks cloud-upserted tickets as synced".
- [x] 6.4 Manual: airplane-mode create → reconnect → ticket appears in Supabase — VERIFIED 2026-12-17 (absent while offline, synced after reconnect).
- [x] 6.5 Manual: cold-open history/list shows no Supabase ticket fetch on mount — VERIFIED 2026-12-17 (no `get-tickets` logs).

### December 19 follow-up

- [x] Test that an older acknowledgment leaves a newer edit pending until it is sent.
- [x] Test that cloud merges cannot restore deleted tickets before or after acknowledgment.
- [x] Test item persistence and number/price normalization on local reload.
- [x] Add item and coin indices to generated distribution entries.
- [x] Run the automated suite. 12 suites and 44 tests passed.
- [ ] Verify offline edits, deletion and reconnect on a device with a live cloud account.
- [ ] Verify distribution display and printing with repeated numbers and prices on a device.

The project-wide TypeScript check still reports an existing error in `services/cloudSync.ts` at line 209. This follow-up did not change that file.

**Test infrastructure note:** `__tests__/ticketRepository.test.ts` uses an in-memory fake SQLite + mocked `CloudSync`/`authStore`/`AsyncStorage`. `jest.config.js` gained `forceExit: true` because the repository's 5-min sync `setInterval` keeps a handle open.

---

## Order rationale

| Phase | Why this order |
|-------|----------------|
| 1 | Kills the ongoing network/AsyncStorage storm — biggest user-visible win, isolated change |
| 2 | Removes the per-ticket cloud re-push amplification during fetches |
| 3 | Small payload change; required before any future caching work |
| 4 | Pure UI perf; independent of sync fixes, do after network is quiet so profiling is clean |
| 5 | Conformance sweep once mechanics are stable |
| 6 | Lock in behavior with tests |

## Out of scope (explicitly NOT in this plan)

- Realtime ticket subscriptions (Supabase Realtime / websocket push of ticket changes) — spec says lists are derived locally; revisit only if multi-device live ticket sync becomes a requirement.
- Changing the edge function API — client-side fixes above don't require it.
- Migrating AsyncStorage queue to SQLite — debouncing may be enough; revisit if queue grows large.
- **Offline-visibility gap for admin dashboard (future):** tickets created offline reach Supabase only on reconnect + next sync trigger (≤5 min foreground, or next launch). When building the admin monitoring dashboard, either show per-user pending-sync status or route ticket events through the WS/Socket.IO relay → Supabase. See spec §2.3 known limitation.
