# Platform Improvement Plan

## Goal

Assume the Supabase project is currently healthy. This is a proactive improvement plan, not incident remediation: preserve working data and configuration, and change database or security controls only when review identifies a clear need. Plan the legacy API-key transition before its early-2027 retirement. Do not upgrade production until staging, backups, and rollback steps have been verified.

## 1. Confirm the healthy Supabase baseline

- [ ] Record and verify the PostgreSQL version used by each Supabase environment. The owner reported `17.12.0.002` and also mentioned `17.1`; confirm the authoritative dashboard value before selecting an upgrade target. PostgreSQL upstream lists 19.0 as its latest major as of 2026-12-03, but do not assume Supabase offers it for this project.
- [ ] Confirm current Supabase health/monitoring status and note any existing operational constraints.
- [ ] Inventory schemas, tables, views, functions, triggers, extensions, indexes, and scheduled jobs.
- [ ] Review the current migration history and identify schema drift not represented by migrations.
- [ ] Inventory RLS policies, grants, and Storage buckets/policies.
- [ ] Record Supabase Auth configuration and the locations where public and server-only keys are used.
- [ ] Confirm a staging project exists and document backup, restore, and rollback procedures.
- [ ] Record how TypeScript database types are generated and where they are checked in.

**Exit criteria:** The known-good schema/configuration, migration state, environments, health status, and recovery process are documented. Record any newly discovered issue separately rather than assuming the project is unhealthy.

### Local repository findings so far

- The repository has `migrations/001_initial_schema.sql` through `003_agenda_numbers_table.sql`, but no `supabase/config.toml`; the live migration history and schema drift cannot be confirmed locally.
- `utils/supabase.ts` contains a handwritten `Database` type; no generated database-types file or type-generation script was found.
- `rls_fix.sql` and `migrations/003_agenda_numbers_table.sql` define unconditional policies for some data operations. These are local script contents only; verify the deployed policies before deciding whether any change is needed.
- `tickets_schema.sql` drops tables with `CASCADE`. Treat it as a legacy/destructive script and do not run it against staging or production without an explicit reviewed migration plan.
- The project-local Supabase CLI is available, but it is not authenticated. The live PostgreSQL version, deployed RLS policies, backup status, and project health metrics remain unverified here. The project owner reports that Supabase is healthy.
- The owner reports that legacy Supabase API keys are scheduled for retirement in early 2027; migrate client usage to a publishable key and keep any secret key server-only.
- The publishable key has been configured in the ignored local `.env`; its value must not be copied into documentation or source control. Confirm deployment/build environments are configured separately.

## 2. Plan the PostgreSQL upgrade

_Depends on: Supabase baseline audit._

- [ ] Select the newest PostgreSQL version that Supabase currently offers for this project, not simply the newest upstream release. PostgreSQL 19.0 is the upstream latest as of 2026-12-03; use it only if the Supabase dashboard confirms an eligible upgrade path. Otherwise, record the newest available Supabase version and revisit later.
- [ ] Verify the Supabase-supported upgrade path, prerequisites, and required intermediate versions in the dashboard and [Supabase upgrade documentation](https://supabase.com/docs/guides/platform/upgrading). Use the [PostgreSQL versioning page](https://www.postgresql.org/support/versioning/) to confirm upstream release and support status.
- [ ] Check each installed extension, function, trigger, and migration for compatibility with the target version.
- [ ] Review PostgreSQL and Supabase release notes for breaking changes relevant to this schema and application.
- [ ] Identify expected downtime, maintenance window, database size/performance considerations, and application compatibility risks.
- [ ] Document backup timing, restore validation, rollback criteria, and who will approve production rollout.
- [ ] Define staging smoke tests for database queries, authentication, Storage, and application sync.

**Exit criteria:** The target version and a reviewed, reversible upgrade procedure are documented.

## 3. Upgrade and validate staging

_Depends on: approved PostgreSQL upgrade plan._

- [ ] Take or verify a recoverable staging backup.
- [ ] Apply the PostgreSQL upgrade to staging using the Supabase-supported procedure.
- [ ] Apply all pending database migrations in order.
- [ ] Regenerate TypeScript database types and review the diff.
- [ ] Run database tests and smoke-test representative reads/writes, authentication, Storage, and sync flows.
- [ ] Check query performance, logs, extension health, and migration/schema drift.
- [ ] Test restoring the staging backup or otherwise verify the documented recovery path.
- [ ] Record results and resolve blockers before planning production.

**Exit criteria:** Staging passes the agreed checks and recovery is verified.

## 4. Review existing RLS policies

_Depends on: Supabase baseline audit. Can proceed alongside PostgreSQL upgrade planning._

- [ ] Confirm RLS is enabled where required and document any intentional exceptions.
- [ ] Review each existing policy for least privilege, correct command scope, and safe defaults; preserve policies that are already correct.
- [ ] Use Supabase's existing Postgres roles rather than treating API-key types as roles: a publishable key maps to `anon` without a user JWT and `authenticated` with one; a secret key maps to `service_role`, which bypasses RLS. Do not create replacement roles just to migrate API keys.
- [ ] Check table grants as well as RLS policies; grants determine whether a role can reach a table before row policies determine which rows it can access.
- [ ] Verify user-owned rows are constrained to the authenticated user's identity (for example, `auth.uid()`) where applicable.
- [ ] Verify admin access is based on trusted server-side claims/roles, not client-supplied fields.
- [ ] Review views, RPCs/functions, grants, and `SECURITY DEFINER` usage for policy bypasses.
- [ ] Review Storage bucket visibility and object-level policies.
- [ ] Confirm service-role credentials are never shipped to the mobile app or exposed through client APIs.
- [ ] Add positive and negative tests for anonymous users, owners, other authenticated users, and administrators.

**Exit criteria:** Existing access rules are documented and tested. Make only minimal policy changes for confirmed gaps, with tests for permitted and denied cases.

## 5. Review authentication and application security posture

_Depends on: Supabase baseline audit. Can proceed alongside RLS work._

- [ ] Confirm public client configuration is separated from server-only secrets; check environment files and build configuration.
- [ ] Check application code and logs for exposed credentials, tokens, personal data, and overly detailed error output.
- [ ] Review session persistence, expiration, refresh, sign-out, and account-recovery flows.
- [ ] Review server/API endpoints for authentication, authorization, input validation, and rate limiting.
- [ ] Review Storage uploads/downloads for ownership checks, file constraints, and exposure.
- [ ] If an exposed or at-risk secret is found, rotate it and remove it from active configuration.
- [ ] Confirm the secret key previously shared outside trusted secret storage has been revoked/rotated; only configure a replacement in a trusted server-side secret store if server operations need it.
- [ ] Document security findings, severity, owner, and remediation status.

**Exit criteria:** Existing controls are documented; confirmed gaps are fixed or explicitly tracked. Do not rotate healthy credentials without a reason.

## 6. Migrate from legacy Supabase API keys

_Depends on: authentication and application security review. Complete before the provider's legacy-key retirement deadline._

- [ ] Inventory legacy `anon` and `service_role` key usage in application code, local environment configuration, build configuration, CI, and any trusted server.
- [x] Configure the supplied publishable key in the ignored local `.env`; do not record its value in documentation or source control. Configure each deployed build environment separately.
- [x] Update the mobile client to require `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, reject legacy anon/secret keys, and document the client/server key boundary. The publishable key may be bundled in the client; it is not a substitute for RLS.
- [ ] Create or rotate a secret key only if a trusted server operation requires elevated access. Keep it out of all `EXPO_PUBLIC_*` variables, mobile bundles, and client-side code; it maps to `service_role` and bypasses RLS.
- [ ] Verify ordinary client requests still obey RLS and that no server-only key is present in the Android JavaScript bundle or app configuration.
- [ ] Validate the new key configuration in staging, then migrate deployed builds and trusted services before revoking legacy keys.
- [ ] Confirm the retirement date and key-rotation procedure in current Supabase project documentation/dashboard.

**Exit criteria:** All clients and trusted services use the appropriate new key type, secret material remains server-side, and legacy keys can be retired without interrupting service.

## 7. Improve Expo Router navigation

_Independent of the database work._

- [ ] Inventory route files, route groups, tabs, redirects, and duplicate or hidden routes.
- [ ] Review typed-route usage and resolve route/type mismatches.
- [ ] Define consistent authenticated and unauthenticated navigation behavior.
- [ ] Verify deep links, back-button behavior, not-found handling, and navigation after login/logout.
- [ ] Ensure route modules export valid screens and avoid eagerly initializing optional native modules.
- [ ] Add focused tests for critical navigation flows and route fallbacks.
- [ ] Review the resulting navigation with the product owner before removing or renaming routes.

**Exit criteria:** Critical user flows have predictable redirects, back behavior, deep links, and error/fallback screens.

## 8. Final validation and rollout

_Depends on: staging upgrade, RLS review, authentication/security review, API-key migration, and navigation improvements._

- [ ] Run TypeScript checks, lint, unit tests, database/RLS tests, and an Android JavaScript export.
- [ ] Verify staging and production builds use the intended publishable key and contain no secret key.
- [ ] Test the app against staging using representative user roles and realistic data.
- [ ] Confirm backup/restore, rollback criteria, and production monitoring are ready.
- [ ] Obtain approval before applying the PostgreSQL upgrade or policy changes to production.
- [ ] If staging and review show no changes are needed, document the no-op rather than introducing unnecessary production changes.
- [ ] Roll out during the approved window and monitor database health, application errors, auth, and sync.
- [ ] Record the final PostgreSQL version, migration state, test results, and follow-up work.

**Exit criteria:** Production changes are approved, observable, and have a verified recovery path.
