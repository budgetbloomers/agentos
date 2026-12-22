-- migration-077 — Vehicle Tracking takes BI Inactive, and the dialled-leads query is fast (Spec Kit 087, 2026-12-22)
--
--   1. vt_uploads.kind          + 'bi_inactive'   the cancellations file
--   2. cancel_reason / reason   + 'reported'      Cancelled typed on Schedulers Data ('dropped' and 'deactivated' stand)
--   3. vt_upload_commit         073's function, plus: bi_inactive needs an opened book and never opens it; each reason is
--                               accepted only from the kind that can prove it; no kind gives a status it cannot decide
--   4. vt_dialled_leads         the same answers, 27 s average before. It read every month of the dialler lake and cleaned the
--                               agent code once per CALL. Now it reads only the months asked for, cleans each distinct code
--                               once, and remembers a window closed for a week for a day at a time (vt_leads_cache). A newer window,
--                               whose last dialler files may still be coming in, is always counted live.
--   5. vt_upload_revert         076's function: an upload that ADDED sales from Schedulers Data can still be undone
--   6. vt_case_events_on_idx    dropped: never scanned once since 071, and written on every status change
--
-- No stored case, event or receipt is changed. RLS on, no policy; EXECUTE revoked after each definition (the 049 rule).
-- Apply: node tools/apply-migration.mjs supabase/migration-077-vt-bi-inactive.sql   (one transaction, after 076)
-- Guarded by nicks_code/diagnostics/verify-vt-bi-inactive.mjs §Q.

set local lock_timeout = '3s';

-- ------------------------------------------------------------------------------------------------- 1 + 2 · vocabulary
alter table vt_uploads drop constraint if exists vt_uploads_kind_check;
alter table vt_uploads add constraint vt_uploads_kind_check
  check (kind in ('bi_fitted', 'sched_missed', 'opening_book', 'schedulers_data', 'bi_inactive'));
alter table vt_cases drop constraint if exists vt_cases_cancel_reason_check;
alter table vt_cases add constraint vt_cases_cancel_reason_check
  check (cancel_reason is null or cancel_reason in ('dropped', 'deactivated', 'reported'));
alter table vt_case_events drop constraint if exists vt_case_events_reason_check;
alter table vt_case_events add constraint vt_case_events_reason_check
  check (reason is null or reason in ('dropped', 'deactivated', 'reported'));

-- ------------------------------------------------------------------------------------------------- 3 · the commit
create or replace function vt_upload_commit(p_id bigint, p_base_rev bigint, p_counts jsonb, p_unmatched jsonb, p_warnings jsonb,
                                            p_quiet_ack boolean, p_cases int, p_events int, p_user text)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare u vt_uploads%rowtype; r vt_book_rev%rowtype; nc int; ne int; v_rev bigint; res jsonb; v_bad text;
        v_today date := coalesce(nullif(current_setting('vt.today', true), '')::date, (now() at time zone 'Africa/Johannesburg')::date);
begin
  select * into u from vt_uploads where id = p_id for update;
  if not found then raise exception 'unknown_upload: %', p_id; end if;
  if u.uploaded_by is distinct from p_user then raise exception 'not_owner: upload % was begun by another account', p_id; end if;
  if u.state = 'committed' then return u.result || jsonb_build_object('already', true); end if;   -- idempotent re-commit
  if u.state <> 'staging' then raise exception 'not_staging: upload % is %', p_id, u.state; end if;
  if (p_counts is not null and (jsonb_typeof(p_counts) <> 'object' or octet_length(p_counts::text) > 4096))
     or (p_unmatched is not null and (jsonb_typeof(p_unmatched) <> 'array' or jsonb_array_length(p_unmatched) > 2000 or octet_length(p_unmatched::text) > 49152))
     or (p_warnings is not null and (jsonb_typeof(p_warnings) <> 'array' or jsonb_array_length(p_warnings) > 200 or octet_length(p_warnings::text) > 16384)) then
    raise exception 'bad_receipt: counts must be an object (<= 4 KB), unmatched an array (<= 2000, <= 48 KB), warnings an array (<= 200, <= 16 KB)';
  end if;
  select * into r from vt_book_rev where id = 1 for update;                                         -- the CAS lock
  if r.rev <> p_base_rev then raise exception 'version_conflict: the book is at rev %, this upload was merged on rev %', r.rev, p_base_rev; end if;
  -- the kinds that work on a book BI Active opened (072; 'bi_inactive' since 087). The exception NAME is unchanged on purpose.
  if u.kind in ('opening_book', 'schedulers_data', 'bi_inactive') and r.opened_on is null then
    raise exception 'opening_book_before_first_day: load a BI Active file first';
  end if;
  select count(*) filter (where kind = 'case'), count(*) filter (where kind = 'event') into nc, ne from vt_upload_stage where upload_id = p_id;
  if nc > 60000 or ne > 60000 then raise exception 'commit_too_large: % cases / % events (at most 60000 of each per commit)', nc, ne; end if;
  if nc <> coalesce(p_cases, -1) or ne <> coalesce(p_events, -1) then
    raise exception 'stage_incomplete: staged % cases / % events, the commit expects % / %', nc, ne, p_cases, p_events;
  end if;
  select (s.row->>'case_number')::bigint::text into v_bad from vt_upload_stage s where s.upload_id = p_id and s.kind = 'case'
   group by (s.row->>'case_number')::bigint having count(*) > 1 limit 1;
  if v_bad is not null then raise exception 'duplicate_case: case % appears more than once in this upload', v_bad; end if;
  select (s.row->>'case_number')::bigint::text into v_bad from vt_upload_stage s where s.upload_id = p_id and s.kind = 'event'
   group by (s.row->>'case_number')::bigint, (s.row->>'on_date')::date, s.row->>'to_status' having count(*) > 1 limit 1;
  if v_bad is not null then raise exception 'duplicate_event: case % has the same status change twice in this upload', v_bad; end if;
  select x.case_number::text into v_bad
    from vt_upload_stage s, jsonb_to_record(s.row) as x(case_number bigint, first_seen date, last_seen date, status_on date, sold_on date, appt_on date, fitted_on date)
   where s.upload_id = p_id and s.kind = 'case'
     and (greatest(x.first_seen, x.last_seen, x.status_on) > v_today + 1 or greatest(x.sold_on, x.appt_on, x.fitted_on) > v_today + 400
          or least(x.first_seen, x.last_seen, x.status_on, x.sold_on, x.appt_on, x.fitted_on) < date '2000-01-01')
   limit 1;
  if v_bad is null then
    select x.case_number::text into v_bad
      from vt_upload_stage s, jsonb_to_record(s.row) as x(case_number bigint, on_date date, appt_on date)
     where s.upload_id = p_id and s.kind = 'event'
       and (x.on_date > v_today + 1 or x.appt_on > v_today + 400 or least(x.on_date, x.appt_on) < date '2000-01-01')
     limit 1;
  end if;
  if v_bad is not null then raise exception 'bad_date: case % carries a date outside 2000-01-01 .. % (today + 1; + 400 for sale, appointment, fitment)', v_bad, v_today + 1; end if;
  -- A 'dropped' cancellation (2026-11-23 fix) is only ever written by the daily file that COMPLETES its extract day: dated
  -- that day, the other daily kind of the same date already committed, and no later day complete. Checked under the
  -- revision lock taken above, so two stations committing the day's two files are serialised and the second one decides.
  select x.case_number::text into v_bad
    from vt_upload_stage s, jsonb_to_record(s.row) as x(case_number bigint, to_status text, reason text, on_date date)
   where s.upload_id = p_id and s.kind = 'event' and x.to_status = 'cancelled' and x.reason = 'dropped'
     and (u.kind not in ('bi_fitted', 'sched_missed') or x.on_date is distinct from u.extract_on
          or not exists (select 1 from vt_uploads o where o.state = 'committed' and o.extract_on = u.extract_on
                          and o.kind = case u.kind when 'bi_fitted' then 'sched_missed' else 'bi_fitted' end)
          or exists (select 1 from vt_uploads a join vt_uploads b on b.extract_on = a.extract_on and b.kind = 'sched_missed' and b.state = 'committed'
                      where a.kind = 'bi_fitted' and a.state = 'committed' and a.extract_on > u.extract_on))
   limit 1;
  if v_bad is not null then raise exception 'bad_cancel: case % is marked dropped, but this upload does not complete the newest extract day (both files of %)', v_bad, u.extract_on; end if;
  -- 087: the other two reasons, each only from a file that can prove it; and no status from a file that cannot decide it.
  select x.case_number::text into v_bad
    from vt_upload_stage s, jsonb_to_record(s.row) as x(case_number bigint, to_status text, reason text)
   where s.upload_id = p_id and s.kind = 'event' and x.to_status = 'cancelled'
     and ((x.reason = 'reported' and u.kind <> 'schedulers_data') or (x.reason = 'deactivated' and u.kind not in ('bi_fitted', 'bi_inactive')))
   limit 1;
  if v_bad is not null then raise exception 'bad_cancel: case % is cancelled for a reason a % file cannot give', v_bad, u.kind; end if;
  select x.case_number::text into v_bad
    from vt_upload_stage s, jsonb_to_record(s.row) as x(case_number bigint, to_status text)
   where s.upload_id = p_id and s.kind = 'event'
     and ((u.kind = 'bi_inactive' and x.to_status <> 'cancelled') or (u.kind = 'schedulers_data' and x.to_status = 'fitted'))
   limit 1;
  if v_bad is not null then raise exception 'bad_status: a % file may not give case % that status', u.kind, v_bad; end if;
  v_rev := r.rev + 1;
  -- 072 (2 of 4): the seven Schedulers Data columns are read off the staged row …
  insert into vt_cases (case_number, status, status_on, sold_on, sold_basis, first_seen, last_seen, appt_on, fitted_on, sm_attempt, products,
                        bundle, charge_ex, partner_raw, lead_source, seller_name, seller_cb, seller_match, cancel_reason,
                        scheduler_name, scheduler_cb, gwp_rpt, referring_name, referring_cb, campaign_rpt, result_rpt, last_upload, rev, updated_at)
  select x.case_number, x.status, x.status_on, x.sold_on, x.sold_basis, x.first_seen, x.last_seen, x.appt_on, x.fitted_on, x.sm_attempt,
         coalesce(x.products, '{}'), x.bundle, x.charge_ex, x.partner_raw, x.lead_source, x.seller_name, x.seller_cb, x.seller_match, x.cancel_reason,
         x.scheduler_name, x.scheduler_cb, x.gwp_rpt, x.referring_name, x.referring_cb, x.campaign_rpt, x.result_rpt, p_id, v_rev, now()
    from vt_upload_stage s,
         jsonb_to_record(s.row) as x(case_number bigint, status text, status_on date, sold_on date, sold_basis text, first_seen date, last_seen date,
                                     appt_on date, fitted_on date, sm_attempt text, products text[], bundle text, charge_ex numeric, partner_raw text,
                                     lead_source text, seller_name text, seller_cb text, seller_match text, cancel_reason text,
                                     scheduler_name text, scheduler_cb text, gwp_rpt numeric, referring_name text, referring_cb text,
                                     campaign_rpt text, result_rpt text)
   where s.upload_id = p_id and s.kind = 'case'
  on conflict (case_number) do update set
    status = excluded.status, status_on = excluded.status_on, sold_on = excluded.sold_on, sold_basis = excluded.sold_basis,
    first_seen = excluded.first_seen, last_seen = excluded.last_seen, appt_on = excluded.appt_on, fitted_on = excluded.fitted_on,
    sm_attempt = excluded.sm_attempt, products = excluded.products, bundle = excluded.bundle, charge_ex = excluded.charge_ex,
    partner_raw = excluded.partner_raw, lead_source = excluded.lead_source, seller_name = excluded.seller_name, seller_cb = excluded.seller_cb,
    seller_match = excluded.seller_match, cancel_reason = excluded.cancel_reason,
    -- 072 (3 of 4): … and PRESERVED when the upload does not carry them (plan risk 3). A BI or Scheduled & Missed
    -- commit sends null for all seven, and a null must never blank what the Schedulers Data upload set.
    scheduler_name = coalesce(excluded.scheduler_name, vt_cases.scheduler_name),
    scheduler_cb   = coalesce(excluded.scheduler_cb,   vt_cases.scheduler_cb),
    gwp_rpt        = coalesce(excluded.gwp_rpt,        vt_cases.gwp_rpt),
    referring_name = coalesce(excluded.referring_name, vt_cases.referring_name),
    referring_cb   = coalesce(excluded.referring_cb,   vt_cases.referring_cb),
    campaign_rpt   = coalesce(excluded.campaign_rpt,   vt_cases.campaign_rpt),
    result_rpt     = coalesce(excluded.result_rpt,     vt_cases.result_rpt),
    last_upload = excluded.last_upload, rev = excluded.rev, updated_at = excluded.updated_at;
  insert into vt_case_events (case_number, on_date, from_status, to_status, appt_on, reason, upload_id)
  select x.case_number, x.on_date, x.from_status, x.to_status, x.appt_on, x.reason, p_id
    from vt_upload_stage s,
         jsonb_to_record(s.row) as x(case_number bigint, on_date date, from_status text, to_status text, appt_on date, reason text)
   where s.upload_id = p_id and s.kind = 'event'
  on conflict (case_number, on_date, to_status) do update set
    from_status = excluded.from_status, appt_on = excluded.appt_on, reason = excluded.reason, upload_id = excluded.upload_id
   where (vt_case_events.from_status, vt_case_events.appt_on, vt_case_events.reason) is distinct from (excluded.from_status, excluded.appt_on, excluded.reason);
  -- 072 (4 of 4): a Schedulers Data commit stamps opening_book_on exactly as the opening book did — same column, same
  -- meaning ("a sheet has supplied sale dates from before the first upload"), first value kept (plan U-5).
  update vt_book_rev set rev = v_rev,
         opened_on = coalesce(opened_on, case when u.kind not in ('opening_book', 'schedulers_data', 'bi_inactive') then u.extract_on end),
         opening_book_on = coalesce(opening_book_on, case when u.kind in ('opening_book', 'schedulers_data') then u.extract_on end),
         updated_at = now()
   where id = 1;
  res := jsonb_build_object('rev', v_rev, 'cases', nc, 'events', ne, 'upload', p_id);
  update vt_uploads set state = 'committed', committed_at = now(), counts = p_counts, unmatched = coalesce(p_unmatched, '[]'::jsonb),
         warnings = coalesce(p_warnings, '[]'::jsonb), quiet_day_ack = coalesce(p_quiet_ack, false), rev_after = v_rev, result = res
   where id = p_id;
  delete from vt_upload_stage where upload_id = p_id;
  return res;
end $$;
revoke execute on function vt_upload_commit(bigint, bigint, jsonb, jsonb, jsonb, boolean, int, int, text) from public, anon, authenticated;
grant execute on function vt_upload_commit(bigint, bigint, jsonb, jsonb, jsonb, boolean, int, int, text) to service_role;

-- ------------------------------------------------------------------------------------------------- 4 · dialled leads
create table if not exists vt_leads_cache (
  p_from    date        not null,
  p_to      date        not null,
  rows      jsonb       not null check (jsonb_typeof(rows) = 'array'),
  built_at  timestamptz not null default now(),
  primary key (p_from, p_to)
);
comment on table vt_leads_cache is 'Spec 087: vt_dialled_leads answers for windows closed for a week, reused for a day. Safe to empty at any time.';
alter table vt_leads_cache enable row level security;
revoke all on vt_leads_cache from public, anon, authenticated;
grant select, insert, update, delete on vt_leads_cache to service_role;

create or replace function vt_dialled_leads(p_from date, p_to date)
returns jsonb language plpgsql volatile security invoker set search_path = public set work_mem = '32MB' as $$
declare v_rows jsonb; v_closed boolean;
        -- vici_calls is partitioned on call_date; call_day is the SAST day of it, so a day either side always covers it
        v_lo timestamptz := (p_from - 1)::timestamptz; v_hi timestamptz := (p_to + 2)::timestamptz;
begin
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 62 then return null; end if;
  v_closed := p_to < (now() at time zone 'Africa/Johannesburg')::date - 7;   -- a week for late dialler files
  if v_closed then
    select c.rows into v_rows from vt_leads_cache c where c.p_from = vt_dialled_leads.p_from and c.p_to = vt_dialled_leads.p_to and c.built_at > now() - interval '1 day';
    if found then return jsonb_build_object('from', p_from, 'to', p_to, 'rows', v_rows); end if;
  end if;
  with d as materialized (
    select distinct v.employee_code e, v.agent_login a, v.lead_id l from vici_calls v
     where v.call_day between vt_dialled_leads.p_from and vt_dialled_leads.p_to and v.call_date >= v_lo and v.call_date < v_hi and v.lead_id <> ''
  ), m as materialized (
    select x.e, x.a, norm_cb(coalesce(nullif(btrim(x.e), ''), x.a)) cb from (select distinct d.e, d.a from d) x
  ), n as (
    select y.cb, count(*) leads from (select distinct m.cb, d.l from d join m on m.a = d.a and m.e is not distinct from d.e where m.cb is not null) y group by y.cb
  )
  select coalesce(jsonb_agg(jsonb_build_object('code', n.cb, 'leads', n.leads) order by n.cb), '[]'::jsonb) into v_rows from n;
  if v_closed then
    delete from vt_leads_cache c where c.built_at < now() - interval '7 days';
    insert into vt_leads_cache as c (p_from, p_to, rows, built_at) values (vt_dialled_leads.p_from, vt_dialled_leads.p_to, v_rows, now())
      on conflict on constraint vt_leads_cache_pkey do update set rows = excluded.rows, built_at = excluded.built_at;
  end if;
  return jsonb_build_object('from', p_from, 'to', p_to, 'rows', v_rows);
end $$;
comment on function vt_dialled_leads(date, date) is 'Unique ViciDial leads per agent CB in [p_from, p_to] (≤ 62 days): Conversion''s denominator for the VT score (spec 074). Spec 087: reads only the months asked for; a window closed for a week is remembered for a day.';
revoke execute on function vt_dialled_leads(date, date) from public, anon, authenticated;
grant execute on function vt_dialled_leads(date, date) to service_role;

-- ------------------------------------------------------------------------------------------------- 5 · the undo
create or replace function vt_upload_revert(p_id bigint, p_base_rev bigint, p_delete bigint[], p_restore jsonb, p_user text)
returns jsonb language plpgsql volatile security invoker set search_path = public as $$
declare r vt_book_rev; u vt_uploads; v_rev bigint; v_touched bigint; v_given bigint; v_bad text; n_del int; n_res int; n_ev int;
begin
  if coalesce(btrim(p_user), '') = '' then raise exception 'revert_no_user'; end if;
  select * into r from vt_book_rev where id = 1 for update;
  if r.rev is distinct from p_base_rev then raise exception 'version_conflict: the book is at revision %, not %', r.rev, p_base_rev; end if;
  select * into u from vt_uploads where id = p_id;
  if u.id is null or u.state <> 'committed' then raise exception 'revert_not_committed: upload % is not a committed upload', p_id; end if;
  if exists (select 1 from vt_uploads where state = 'committed' and id > p_id) then
    raise exception 'revert_not_newest: a later upload has been committed since %', p_id;
  end if;
  p_delete := coalesce(p_delete, '{}'); p_restore := coalesce(p_restore, '[]'::jsonb);
  select count(*) into v_touched from vt_cases where last_upload = p_id;
  select count(*) into v_given from (select unnest(p_delete) cn union select (e->>'case_number')::bigint from jsonb_array_elements(p_restore) e) g;
  if v_given <> v_touched or v_given <> cardinality(p_delete) + jsonb_array_length(p_restore) then
    raise exception 'revert_set_mismatch: % cases were last written by upload %, the revert names %', v_touched, p_id, v_given;
  end if;
  select g.cn::text into v_bad from (select unnest(p_delete) cn union select (e->>'case_number')::bigint from jsonb_array_elements(p_restore) e) g
   where not exists (select 1 from vt_cases c where c.case_number = g.cn and c.last_upload = p_id) limit 1;
  if v_bad is not null then raise exception 'revert_set_mismatch: case % was not last written by upload %', v_bad, p_id; end if;
  select d.cn::text into v_bad from unnest(p_delete) d(cn)
   where exists (select 1 from vt_case_events e where e.case_number = d.cn and e.upload_id <> p_id) limit 1;
  if v_bad is not null then raise exception 'revert_delete_has_history: case % has events from another upload, so % did not create it', v_bad, p_id; end if;
  select d.cn::text into v_bad from unnest(p_delete) d(cn) join vt_cases c on c.case_number = d.cn where c.first_seen < u.extract_on
     -- 087: a sale Schedulers Data ADDED is first seen on its sale day; its opening event (from nothing) proves who created it
     and not (u.kind = 'schedulers_data' and exists (select 1 from vt_case_events e where e.case_number = d.cn and e.upload_id = p_id and e.from_status is null)) limit 1;
  if v_bad is not null then raise exception 'revert_delete_predates: case % was first seen before upload % (%), so it did not create it', v_bad, p_id, u.extract_on; end if;
  v_rev := r.rev + 1;
  delete from vt_case_events where upload_id = p_id; get diagnostics n_ev = row_count;
  delete from vt_cases where case_number = any (p_delete); get diagnostics n_del = row_count;
  update vt_cases c set
    status = x.status, status_on = x.status_on, sold_on = x.sold_on, sold_basis = x.sold_basis, first_seen = x.first_seen, last_seen = x.last_seen,
    appt_on = x.appt_on, fitted_on = x.fitted_on, sm_attempt = x.sm_attempt, products = coalesce(x.products, '{}'), bundle = x.bundle,
    charge_ex = x.charge_ex, partner_raw = x.partner_raw, lead_source = x.lead_source, seller_name = x.seller_name, seller_cb = x.seller_cb,
    seller_match = x.seller_match, cancel_reason = x.cancel_reason, scheduler_name = x.scheduler_name, scheduler_cb = x.scheduler_cb,
    gwp_rpt = x.gwp_rpt, referring_name = x.referring_name, referring_cb = x.referring_cb, campaign_rpt = x.campaign_rpt, result_rpt = x.result_rpt,
    last_upload = x.last_upload, rev = v_rev, updated_at = now()
  from jsonb_to_recordset(p_restore) as x(case_number bigint, status text, status_on date, sold_on date, sold_basis text, first_seen date, last_seen date,
       appt_on date, fitted_on date, sm_attempt text, products text[], bundle text, charge_ex numeric, partner_raw text, lead_source text,
       seller_name text, seller_cb text, seller_match text, cancel_reason text, scheduler_name text, scheduler_cb text, gwp_rpt numeric,
       referring_name text, referring_cb text, campaign_rpt text, result_rpt text, last_upload bigint)
  where c.case_number = x.case_number;
  get diagnostics n_res = row_count;
  update vt_book_rev set rev = v_rev, updated_at = now() where id = 1;
  update vt_uploads set state = 'reverted',
         warnings = coalesce(warnings, '[]'::jsonb) || jsonb_build_array('Reverted on ' || to_char(now() at time zone 'Africa/Johannesburg', 'YYYY-MM-DD HH24:MI') || ' SAST by ' || p_user
           || ': ' || n_del || ' cases removed, ' || n_res || ' restored, ' || n_ev || ' events removed.'),
         result = coalesce(result, '{}'::jsonb) || jsonb_build_object('reverted_at', now(), 'reverted_by', p_user, 'rev_reverted', v_rev)
   where id = p_id;
  return jsonb_build_object('rev', v_rev, 'deleted', n_del, 'restored', n_res, 'events', n_ev, 'upload', p_id);
end $$;

revoke execute on function vt_upload_revert(bigint, bigint, bigint[], jsonb, text) from public, anon, authenticated;
grant  execute on function vt_upload_revert(bigint, bigint, bigint[], jsonb, text) to service_role;

-- ------------------------------------------------------------------------------------------------- 6 · the unused index
drop index if exists vt_case_events_on_idx;

-- PostgREST caches the schema: ask it to see the changed functions now
notify pgrst, 'reload schema';
