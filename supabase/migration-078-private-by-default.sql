-- migration-078 · nothing in public belongs to the public key (spec 090, Phase A, 2026-12-28)
--
-- WHAT WAS OPEN. Supabase grants every privilege on each new table, view and sequence to `anon` and `authenticated`.
-- Row-level security keeps those roles out of the TABLES. It does not keep them out of 22 VIEWS: a view runs with its
-- owner's rights unless it is security_invoker, so it reads past RLS (staff names, sales per agent, which accounts are
-- on the default password). Eight of them are simple enough for Postgres to accept WRITES through them:
-- accounts_on_default_password writes straight into app_users, role column included.
--
-- WHY IT WAS NOT REACHABLE, AND WHY THAT IS NOT ENOUGH. PostgREST runs lake_pre_request() first on every request, and
-- migration-049 took EXECUTE on it away from these roles, so their requests fail there. That is an accident of one hook.
--
-- WHAT CHANGES. Grants only: no table, column, row, view definition or function body. Nothing in the suite uses these
-- roles (every page talks to the Worker, the Worker and the tools use the secret key = service_role). The block at the
-- end refuses the whole migration if anon/authenticated keep anything, or if service_role loses anything.
--
-- Apply:    node tools/apply-migration.mjs supabase/migration-078-private-by-default.sql     (one transaction)
-- Check:    node tools/audit-db-grants.mjs                                                    (read-only)
-- Undo:     node tools/apply-migration.mjs specs/090-private-by-default/rollback.sql

set local lock_timeout = '5s';   -- never queue behind a running load, and never make one queue behind this

create temporary table grants_before_078 on commit drop as
  -- what service_role can really do, by its own grant or through PUBLIC (the revoke below takes PUBLIC's away)
  select c.oid as obj, p.priv from pg_class c
    cross join unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p(priv)
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f') and has_table_privilege('service_role', c.oid, p.priv)
  union all
  select c.oid, p.priv from pg_class c cross join unnest(array['usage', 'select', 'update']) p(priv)
   where c.relnamespace = 'public'::regnamespace and case when c.relkind = 'S' then has_sequence_privilege('service_role', c.oid, p.priv) end
  union all
  select p.oid, 'execute' from pg_proc p
   where p.pronamespace = 'public'::regnamespace and has_function_privilege('service_role', p.oid, 'execute');

-- 1. what exists today ("all tables" covers views, the materialized view and every partition)
revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke execute on all routines in schema public from public, anon, authenticated;   -- functions and procedures

-- 2. what is created from now on, including the partitions pg_partman adds each month
alter default privileges for role postgres in schema public revoke all on tables from public, anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from public, anon, authenticated;
-- Migration-049 tried this per schema. Postgres gives PUBLIC EXECUTE on a new function by a built-in default that only a
-- GLOBAL revoke removes, so each later migration had to revoke again by hand. service_role keeps its own explicit default
-- in public (049 left it), and gets one in `extensions` so a future extension's functions still work for the Worker.
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema extensions grant execute on functions to service_role;

-- 3. prove it, or undo all of it
do $$
declare v_open text; v_lost int;
begin
  select string_agg(distinct x.obj, ', ') into v_open from (
    select c.relname::text as obj from pg_class c cross join (values ('anon'), ('authenticated')) r(who)
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
       and (has_table_privilege(r.who, c.oid, 'select, insert, update, delete, truncate, references, trigger')
         or has_any_column_privilege(r.who, c.oid, 'select, insert, update, references'))   -- a grant on one column is not a table grant
    union all
    select c.relname::text from pg_class c cross join (values ('anon'), ('authenticated')) r(who)
     where c.relnamespace = 'public'::regnamespace and case when c.relkind = 'S' then has_sequence_privilege(r.who, c.oid, 'usage, select, update') end   -- case: the planner may test a plain AND in any order
    union all
    select p.proname::text from pg_proc p cross join (values ('anon'), ('authenticated')) r(who)
     where p.pronamespace = 'public'::regnamespace and has_function_privilege(r.who, p.oid, 'execute')
  ) x;
  if v_open is not null then raise exception 'migration-078: still open to the public roles: %', left(v_open, 400); end if;

  -- what comes next: no default of ours, in public or global (namespace 0), may name these roles
  select string_agg(distinct case a.grantee when 0 then 'public' else a.grantee::regrole::text end || ':' || d.defaclobjtype::text, ', ') into v_open
    from pg_default_acl d cross join lateral aclexplode(d.defaclacl) a
   where d.defaclrole = 'postgres'::regrole and d.defaclnamespace in (0, 'public'::regnamespace)
     and a.grantee in (0, 'anon'::regrole, 'authenticated'::regrole);
  if v_open is not null then raise exception 'migration-078: new objects would still open to: %', v_open; end if;

  select count(*) into v_lost from grants_before_078 b
   where not coalesce(case
     when b.priv = 'execute' then has_function_privilege('service_role', b.obj, 'execute')
     when (select c.relkind from pg_class c where c.oid = b.obj) = 'S' then has_sequence_privilege('service_role', b.obj, b.priv)
     else has_table_privilege('service_role', b.obj, b.priv) end, false);
  if v_lost > 0 then raise exception 'migration-078: service_role would lose % grant(s)', v_lost; end if;
end $$;
