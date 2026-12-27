# Spec 090 — the database is private by default (Phase A of the Supabase clean-up)

Asked for on 28 Dec 2026: "optimize the supabase tables and organise it the way a backend developer would do it", then "go ahead with Phase A".

**Problem.** Supabase's default grants gave the public roles (`anon`, `authenticated`) every privilege on 104 tables and views and
10 sequences. RLS covers the tables. 22 views read past it, and 8 of those also accept writes (`accounts_on_default_password` →
`app_users`). Today the API refuses these roles only because they may not run the `lake_pre_request` hook.

**Change.** `supabase/migration-078-private-by-default.sql`: grants only. No data, table, view or function body changes.

| Requirement | Proved by |
|---|---|
| R1 The public roles can touch no table, view, sequence or function in `public` | `verify-db-private` P2, `tools/audit-db-grants.mjs` on production |
| R2 New objects, monthly partitions included, start private | `verify-db-private` P4 |
| R3 `service_role` (the Worker, the tools, the tick) loses nothing | the migration's own check, `verify-db-private` P3 |
| R4 Any failure leaves nothing half-applied, and there is an undo | `verify-db-private` P5, P6; `rollback.sql` |

**Evidence that nothing uses the public roles** (production, 28 Dec): in `pg_stat_statements` since 22 Dec, `service_role` ran 567,664
calls and `anon` only our own test queries; no public key in the repo; the QA tool is a different Supabase project.

**Status: LIVE since 28 Dec 2026, about 00:46 SAST.** `audit-db-grants` says CLOSED on production, `service_role` reads the same counts
as before, the web API, the live VT checks (50 + 46) and the site answer. Undo: `rollback.sql`.

**Not covered.** Objects created by `supabase_admin` (not us) keep Supabase's own defaults; `audit-db-grants` would show them.
`lake_pre_request` exists in production but in no migration file: record it in Phase B.
