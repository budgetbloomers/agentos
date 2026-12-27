-- Undo of migration-079: the two indexes exactly as migration-027 made them. Run with tools/apply-migration.mjs, outside the
-- tick (Mon–Fri 06:00–20:00 SAST): building them blocks writes to the two tables until it finishes.
set local lock_timeout = '5s';
create index if not exists vici_group_idx on public.vici_calls (call_day, user_group);
create index if not exists sfopen_status_idx on public.sf_open_cases (snapshot_date, status);
