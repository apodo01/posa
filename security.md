# Security Audit & Simple Remediation Plan — AWRA

## Threat Model & Scope
- **Owner-managed devices:** Each user is responsible for their own device and local app data. Complex local-only hardening (e.g., SQLCipher on `tickets.db`, `AsyncStorage` encryption, restricting OS biometric/passcode fallback for `resetAdminPin`) is intentionally out of scope to keep the app simple.
- **Core security goal:** **Users must not be able to access, modify, or delete other users' data** (tickets, PIN credentials, or admin settings) across the network or backend.

---

## 1. Critical Cross-User & Network Issues

### 1.1 Unrestricted Supabase Row-Level Security (RLS)
- **Locations:**
  - [migrations/008_direct_client_sync.sql](file:///home/a/Downloads/S-main/migrations/008_direct_client_sync.sql)
  - [migrations/007_ticket_columns_and_agenda_tables.sql](file:///home/a/Downloads/S-main/migrations/007_ticket_columns_and_agenda_tables.sql)
- **Issue:**
  - `migrations/008_direct_client_sync.sql` grants `FOR ALL TO anon, authenticated USING (true) WITH CHECK (true)` on `public.users` and `public.tickets`.
  - `migrations/007_ticket_columns_and_agenda_tables.sql` allows any `anon` or `authenticated` caller to read, insert, and update `public.agenda_numbers`.
- **Risk:** Anyone with `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` can read, edit, or delete **any user's** tickets, accounts, and agenda numbers directly via Supabase REST/GraphQL/Realtime APIs.
- **Simple Fix:** Keep database access behind a single Supabase Edge Function (`supabase/functions/sync-tickets`, using `service_role` server-side) that verifies `(code, pin)` and scopes queries/writes to that user (`001` = admin, `002`–`099` = own rows only), then lock down direct `anon`/`authenticated` table access.

### 1.2 Public Exposure of All Users' PIN Salts & Hashes
- **Locations:**
  - [services/supabaseSync_new.ts](file:///home/a/Downloads/S-main/services/supabaseSync_new.ts)
  - [migrations/008_direct_client_sync.sql](file:///home/a/Downloads/S-main/migrations/008_direct_client_sync.sql)
- **Issue:** `public.users` (`pin_salt`, `pin_hash`) is readable by `anon`, and `SupabaseSyncService` downloads `pin_salt` and `pin_hash` to verify 4-digit PINs on the client.
- **Risk:** Any user can fetch every other user's `pin_salt` and `pin_hash` and crack their 4-digit PIN (only 10,000 combinations) in milliseconds.
- **Simple Fix:** Revoke `SELECT` on `public.users` from `anon`/`authenticated` (as in [migrations/006_lock_down_client_user_access.sql](file:///home/a/Downloads/S-main/migrations/006_lock_down_client_user_access.sql)) and verify PINs inside the Edge Function, using [migrations/005_ticket_sync_pin_limits.sql](file:///home/a/Downloads/S-main/migrations/005_ticket_sync_pin_limits.sql) (`record_ticket_sync_pin_attempt`) for rate limiting.

### 1.3 Spoofable PostgreSQL Session Context (`set_current_user_code`)
- **Locations:**
  - [migrations/001_initial_schema.sql](file:///home/a/Downloads/S-main/migrations/001_initial_schema.sql)
  - [migrations/007_ticket_columns_and_agenda_tables.sql](file:///home/a/Downloads/S-main/migrations/007_ticket_columns_and_agenda_tables.sql)
  - [utils/supabase.ts](file:///home/a/Downloads/S-main/utils/supabase.ts)
- **Issue:** `set_current_user_code(TEXT)` is executable by `anon` and accepts any arbitrary code (including `'001'`), which `public.agenda_settings` RLS trusts via `get_current_user_code() = '001'`.
- **Risk:** Any client can impersonate `'001'` (admin) and overwrite `agenda_settings`.
- **Simple Fix:** Revoke `EXECUTE` on `set_current_user_code` from `PUBLIC`, `anon`, and `authenticated`, and gate admin writes in the Edge Function.

### 1.4 Unauthenticated Broadcast Relay Servers & Secret Exposure
- **Locations:**
  - [config.js](file:///home/a/Downloads/S-main/config.js)
  - [server-ws.js](file:///home/a/Downloads/S-main/server-ws.js)
  - [server-http.js](file:///home/a/Downloads/S-main/server-http.js)
  - [server-socketio.js](file:///home/a/Downloads/S-main/server-socketio.js)
  - [websocket-server.js](file:///home/a/Downloads/S-main/websocket-server.js)
- **Issue:**
  - `config.js` defaults to `AUTH_REQUIRED: false`, `API_KEY: null`, and placeholder `JWT_SECRET: 'your-secret-key-change-in-production'`.
  - Even when `AUTH_REQUIRED: true`, auth is only checked on `/health` (and `POST /broadcast` in `server-http.js`), leaving WebSocket/Socket.IO connections, `GET`/`DELETE /broadcasts`, and `GET /config` (which leaks `API_KEY` and `JWT_SECRET` in `server-socketio.js`) unprotected.
- **Risk:** Anyone on the network can read or inject broadcast messages across channels, delete stored broadcasts, or read server secrets via `GET /config`.
- **Simple Fix:** Enforce `authMiddleware` on all HTTP endpoints and WebSocket/Socket.IO connection handshakes, remove secret fields from `GET /config`, restrict Socket.IO CORS to `config.CORS_ORIGINS`, and load `API_KEY` from environment variables.

---

## 2. Moderate & Hygiene Items

### 2.1 Fast PIN Hashing (`SHA-256`)
- **Locations:** [services/auth/store.ts](file:///home/a/Downloads/S-main/services/auth/store.ts), [services/supabaseSync_new.ts](file:///home/a/Downloads/S-main/services/supabaseSync_new.ts)
- **Issue:** PINs are hashed with single-pass `SHA-256(salt:pin)`. Once `public.users` is locked down server-side with rate limiting (`005_ticket_sync_pin_limits.sql`), exposure risk drops sharply; upgrading to PBKDF2-HMAC-SHA256 (or Argon2id/scrypt) adds defense-in-depth if hashes ever leak.
- **Note (Completed):** Weak `Math.random()` salt/device-ID generation and unused `authenticateSimplified` / `remoteUnlock` bypass methods in `services/auth/store.ts` have been cleaned up.

### 2.2 Local Ownership Enforcement (Already Implemented)
- **Locations:** [data/ticketRepository.ts](file:///home/a/Downloads/S-main/data/ticketRepository.ts), [services/cloudSync.ts](file:///home/a/Downloads/S-main/services/cloudSync.ts)
- **Status:** Local SQLite queries (`getAllTickets`, `getTicketById`, `syncWithCloud`) and `CloudSync` helpers already filter/validate by `session.code` unless `session.role === 'admin'`.

---

## 3. Simple Step-by-Step Plan

- [x] **Step 1 — Auth Store Cleanup (`services/auth/store.ts`):** Replace `Math.random()` salts/device IDs with `Crypto.getRandomBytesAsync` and remove unused `authenticateSimplified` / `remoteUnlock` methods.
- [x] **Step 2 — Broadcast Server Auth (`config.js`, `relay-security.js`, `server-*.js`, `websocket-server.js`, `services/broadcastService.ts`, `app/screens/websoket.tsx`):** Enforce LAN-only connections, `API_KEY` pairing authentication on all HTTP routes and WS/Socket.IO handshakes, max 2 paired devices (A & B) per channel, and strip secrets from `GET /config`.
- [x] **Step 3 — Supabase Cross-User Isolation (`supabase/functions/sync-tickets`, `migrations/009_lock_down_cross_user_access.sql`, `services/supabaseSync_new.ts`, `services/cloudSync.ts`):**
  - Implemented server-side PIN verification + scoped ticket/user/agenda operations in `supabase/functions/sync-tickets/index.ts` (using `record_ticket_sync_pin_attempt`).
  - Added `migrations/009_lock_down_cross_user_access.sql` to revoke `anon`/`authenticated` access to `public.users`, `public.tickets`, `agenda_numbers` writes, `agenda_settings` writes, and `set_current_user_code`.
  - Updated `services/supabaseSync_new.ts`, `services/cloudSync.ts`, and `services/auth/store.ts` to sync through `sync-tickets` without exposing `pin_salt` or `pin_hash` to clients.
