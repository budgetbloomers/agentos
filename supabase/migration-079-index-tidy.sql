-- migration-079 — two redundant indexes on the two biggest tables go (spec 091, Phase B of the Supabase clean-up).
--
--   vici_group_idx     vici_calls (call_day, user_group)       ~67 MB   nothing filters or groups by user_group
--   sfopen_status_idx  sf_open_cases (snapshot_date, status)   ~39 MB   nothing filters or groups by status
--
-- They show scans only because Postgres may pick any index that starts with the day. Another one always does:
-- vici_day_idx (call_day, employee_code), and sfopen_owner_idx / sfopen_snap_loaded_idx / the primary key (snapshot_date, …).
-- What they cost is one more index to write for every call and every open case loaded, and memory better used by the others.
--
-- Indexes only: no row, table, view, function or grant changes. Dropping the parent's index drops it on every partition, and
-- partitions made later copy the parent, so they do not get it either. Undo: specs/091-index-tidy/rollback.sql.
-- Applied by tools/apply-migration.mjs in ONE transaction. If a load holds a table for more than 5 s it stops, changing nothing.

set local lock_timeout = '5s';

drop index if exists public.vici_group_idx;
drop index if exists public.sfopen_status_idx;

-- The self-check: each table must still have a valid, whole-table index that starts with its day column. If not, nothing is dropped.
do $$
declare t record;
begin
  for t in select * from (values ('vici_calls', 'call_day'), ('sf_open_cases', 'snapshot_date')) v(tbl, col) loop
    if not exists (
      select 1 from pg_index i
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
        join pg_class ic on ic.oid = i.indexrelid
        join pg_am am on am.oid = ic.relam
       where i.indrelid = ('public.' || t.tbl)::regclass and a.attname = t.col
         and am.amname = 'btree' and i.indisvalid and i.indpred is null) then
      raise exception 'migration-079: % has no other index starting with % — nothing was changed', t.tbl, t.col;
    end if;
  end loop;
end $$;
