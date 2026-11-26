-- migration-074 — VT agents scored on the VAS KPIs (Spec Kit 074, specs/074-vt-agent-score-and-live-data/)
--
-- Owner, 2026-11-26: "the kpi must be the same as the agent from vas analytics … make sure … its not static because data
-- will be uploaded everyday for VT"; "remove gwp for the score and replace it with fitment".
--
-- Two things the VT score needs that no table answered:
--
--   1. vt_dialled_leads(p_from, p_to) → {from, to, rows:[{code, leads}]}
--      Conversion's denominator: UNIQUE leads each agent dialled on ViciDial in the window (a lead dialled twice is one
--      lead). Read-only, SECURITY INVOKER, from the dialler lake. The agent is the call's resolved employee_code, else its
--      `user` login (agent_login — the CB number, zero-padded), through norm_cb. Blank lead ids are not leads.
--
--   2. vt_cycle_targets — one row per VT business month (cycle-YYYY-MM, 26th → 25th, worker/src/cycle.mjs): the Sales
--      Review budgets and the VT conversion target, entered IN THE APP (the VT Upload Station's "Cycle targets" panel), so a
--      new month never needs a code edit again. `rev` is the compare-and-set token: vt_targets_put refuses a write made
--      against an older rev (two stations can never silently overwrite each other). A cycle with no row carries the latest
--      earlier cycle forward — decided by the engine (VTEngine.setCycleTargets), labelled on every page.
--      vt_cycle_targets_log keeps every accepted write (who, when, before, after) — a target is never lost.
--
-- RLS on, no policies: only the Worker's service role reads or writes (non-negotiable: the Worker is the only thing that
-- talks to Supabase). EXECUTE revoked from public/anon/authenticated (the 049 rule — re-checked here for each new function).
--
-- Apply: node tools/apply-migration.mjs supabase/migration-074-vt-score-inputs.sql   (after 073)
-- Guarded by nicks_code/diagnostics/verify-vt-score-db.mjs (rolled back).

set local lock_timeout = '3s';

-- ---- 1. unique dialled leads ---------------------------------------------------------------------------------------
create or replace function vt_dialled_leads(p_from date, p_to date)
returns jsonb language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object('code', x.cb, 'leads', x.n) order by x.cb)
        from (select norm_cb(coalesce(nullif(btrim(v.employee_code), ''), v.agent_login)) as cb, count(distinct v.lead_id) as n
                from vici_calls v
               where v.call_day between p_from and p_to and v.lead_id <> ''
               group by 1) x
       where x.cb is not null), '[]'::jsonb))
  where p_from is not null and p_to is not null and p_from <= p_to and p_to - p_from <= 62
$$;
comment on function vt_dialled_leads(date, date) is 'Spec 074: unique ViciDial leads per agent CB in [p_from, p_to] (≤ 62 days). Conversion''s denominator for the VT score.';

-- ---- 2. cycle targets ---------------------------------------------------------------------------------------------
create table if not exists vt_cycle_targets (
  cycle_key   text        primary key check (cycle_key ~ '^cycle-\d{4}-(0[1-9]|1[0-2])$'),
  targets     jsonb       not null check (jsonb_typeof(targets) = 'object'),
  rev         integer     not null default 1 check (rev >= 1),
  updated_by  text        not null,
  updated_at  timestamptz not null default now()
);
create table if not exists vt_cycle_targets_log (
  id          bigserial   primary key,
  cycle_key   text        not null,
  rev         integer     not null,
  before      jsonb,
  after       jsonb       not null,
  updated_by  text        not null,
  updated_at  timestamptz not null default now()
);
alter table vt_cycle_targets     enable row level security;
alter table vt_cycle_targets_log enable row level security;
revoke all on vt_cycle_targets, vt_cycle_targets_log from public, anon, authenticated;
grant select, insert, update on vt_cycle_targets, vt_cycle_targets_log to service_role;
grant usage on sequence vt_cycle_targets_log_id_seq to service_role;

-- every cycle's targets, oldest first: {rows:[{cycle_key, targets, rev, updated_by, updated_at}]}
create or replace function vt_targets_get()
returns jsonb language sql stable security invoker set search_path = public as $$
  select jsonb_build_object('rows', coalesce(jsonb_agg(jsonb_build_object('cycle_key', t.cycle_key, 'targets', t.targets, 'rev', t.rev,
           'updated_by', t.updated_by, 'updated_at', t.updated_at) order by t.cycle_key), '[]'::jsonb))
    from vt_cycle_targets t
$$;

-- compare-and-set: p_rev is the rev the writer READ (0 = "there is no row yet"). A stale rev is refused with the live row,
-- never applied. → {ok:true, row} | {ok:false, error:'stale', row}
create or replace function vt_targets_put(p_cycle text, p_targets jsonb, p_rev integer, p_user text)
returns jsonb language plpgsql volatile security invoker set search_path = public as $$
declare cur vt_cycle_targets; nxt vt_cycle_targets;
begin
  if p_cycle is null or p_cycle !~ '^cycle-\d{4}-(0[1-9]|1[0-2])$' then raise exception 'vt_targets_bad_cycle'; end if;
  if p_targets is null or jsonb_typeof(p_targets) <> 'object' then raise exception 'vt_targets_bad_body'; end if;
  if coalesce(btrim(p_user), '') = '' then raise exception 'vt_targets_no_user'; end if;
  -- `for update` locks nothing while the cycle has no row: two first saves (both rev 0) would both pass and the second would
  -- overwrite the first. One transaction-scoped lock per cycle serialises them, so the second sees the first's row and is stale.
  perform pg_advisory_xact_lock(hashtext('vt_cycle_targets:' || p_cycle));
  select * into cur from vt_cycle_targets where cycle_key = p_cycle for update;
  if (cur.cycle_key is null and coalesce(p_rev, 0) <> 0) or (cur.cycle_key is not null and cur.rev <> coalesce(p_rev, -1)) then
    return jsonb_build_object('ok', false, 'error', 'stale', 'row', case when cur.cycle_key is null then null else to_jsonb(cur) end);
  end if;
  insert into vt_cycle_targets as t (cycle_key, targets, rev, updated_by, updated_at)
       values (p_cycle, p_targets, 1, p_user, now())
  on conflict (cycle_key) do update set targets = excluded.targets, rev = t.rev + 1, updated_by = excluded.updated_by, updated_at = now()
  returning * into nxt;
  insert into vt_cycle_targets_log (cycle_key, rev, before, after, updated_by) values (p_cycle, nxt.rev, cur.targets, p_targets, p_user);
  return jsonb_build_object('ok', true, 'row', to_jsonb(nxt));
end $$;

revoke execute on function vt_dialled_leads(date, date), vt_targets_get(), vt_targets_put(text, jsonb, integer, text) from public, anon, authenticated;
grant  execute on function vt_dialled_leads(date, date), vt_targets_get(), vt_targets_put(text, jsonb, integer, text) to service_role;
