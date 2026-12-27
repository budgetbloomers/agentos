-- migration-057-engine-views.sql — THE ENGINE INPUT VIEWS (Spec Kit 017, Stage 1, T004)
--
-- Each view hands PULSE one S.* store in the exact shape INGEST.* leaves it today (documented field by field in
-- specs/017-intake-through-the-lake/data-model.md), so the engine runs unchanged and only where it READS moves. They are
-- served by the Worker's GET /api/lake/<view> as a streamed pass-through (no parsing in the Worker); the page builds S.*
-- from them in rebuild() for every switched source (LAKE_SOURCES, default empty).
--
-- WHAT THE VIEWS DECIDE — the rules that lived in the page's ingest, now in SQL, from the facts migration-056 keeps:
--   engine_att_day     S.att[date][cb] = status — call agents only (a blank type counts), Status Code canonical (else the
--                      long Status), the newest file wins per employee-day, leave codes are statuses like any other
--   engine_qa_day      S.evals[date][cb] = [{s,rid,f,dec,cat,pri,camp,dsp,dspSt,st}] for rows with ok — filed on Date of Assessment (else
--                      Submitted At, else Date of Call), one row per Record ID, 0% kept, QA code corrections, and a FULL
--                      export retires every Record ID it no longer carries inside the days it spans
--   engine_sales_day   S.sales[date][owner].a[case] = ex-VAT charge — the newest file owns each of its days (the day is the
--                      record set, so a cancelled sale leaves: net of cancellation), test rows out, uncased lines pooled
--                      under '~uncased', identical lines both counted, money exact to the cent (86.08, never 99/1.15)
--   engine_canc_rows   S.cancRows[acct|contract|deact] for rows with ok — every pull owns its deactivation window: an older stored
--                      cancellation inside it that the pull omits was reversed
--   engine_calls_day   S.calls[date][key] = {talk,calls,ans,opt,saleD} — per-file agent-days folded in upload order, the
--                      later file winning unless the stored day is fuller on BOTH talk and calls (never the union)
--   engine_closed      S.closedcases.rows[case] = {owner,status,opened,d} — one row per case, the first closure stands
--   engine_upload_receipts  the Upload Station's receipts: in the database / duplicate / refused / incomplete / loading
-- ok / call_agent: QA, cancellation and attendance rows PULSE does not count are still delivered (Ops keeps them), each
-- carrying the SQL's verdict; PULSE builds S.* from the rows the view marks ok (call_agent for attendance).
-- WHAT THEY DO NOT DECIDE: Saturdays and public holidays are DATA here (every day is delivered); dataOnlyDay() in the
-- engine decides they are not shifts. Who is ON a report is the engine's too — but every view carries `cb`, the SQL
-- identity through agent_list_current / rake_owner_map, which is NULL for anyone the current list does not name.
--
-- All views are security_invoker (they read with the caller's rights) and readable by service_role only.
-- NOT APPLIED. Applied with 056, with Nick's go-ahead: node tools/apply-migration.mjs supabase/migration-057-engine-views.sql
-- ROLLBACK section at the end (commented out; run it BEFORE 056's).

-- the fuller-day fold: the stored record stays only when it is fuller on BOTH talk and calls (INGEST.viciCalls)
create or replace function vici_fuller_step(s jsonb, n jsonb) returns jsonb
language sql immutable as $$
  select case when s is not null and (s ->> 'talk')::bigint >= (n ->> 'talk')::bigint and (s ->> 'calls')::bigint >= (n ->> 'calls')::bigint then s else n end;
$$;
create or replace aggregate vici_fuller(jsonb) (sfunc = vici_fuller_step, stype = jsonb);

-- the current list's CB for a page key: a CB code by its digits, anything else by its name
create or replace function engine_list_cb(p_key text) returns text
language sql stable as $$
  select case when coalesce(p_key, '') ~* '^CB\d+$'
              then (select norm_cb(employee_code) from agent_list_current where norm_cb(employee_code) = norm_cb(p_key) limit 1)
              else (select cb from rake_owner_map where key = norm_owner(p_key)) end;
$$;

create or replace view engine_att_day with (security_invoker = true) as
select distinct on (a.attendance_date, upper(regexp_replace(a.employee_code, '[^A-Za-z0-9]', '', 'g')))
       a.attendance_date as day,
       upper(regexp_replace(a.employee_code, '[^A-Za-z0-9]', '', 'g')) as key,
       coalesce(nullif(a.status_code, ''), nullif(a.status, ''), '') as status,   -- r['Status Code']||r['Status']||'' — a written '(blank)' is a status (review LOW-6)
       (coalesce(trim(a.employee_type), '') = ''   -- a blank type counts; any other type, '(none)' included, must be Call Agent (INGEST.attendance)
        or lower(trim(a.employee_type)) = lower((select k from engine_rule_lists where list = 'attendance_employee_type' limit 1))) as call_agent,
       engine_list_cb(upper(regexp_replace(a.employee_code, '[^A-Za-z0-9]', '', 'g'))) as cb,
       coalesce(a.employee_code_raw, a.employee_code) as employee_code_raw, a.employee_name, a.title, a.employee_type, a.department, a.reports_to,
       a.status_code, a.status as status_text, a.batch_id, b.file_name as f
  from attendance a
  left join batches b on b.batch_id = a.batch_id
 order by a.attendance_date, upper(regexp_replace(a.employee_code, '[^A-Za-z0-9]', '', 'g')), a.loaded_at desc;

create or replace view engine_qa_day with (security_invoker = true) as
with q0 as (
  select e.*, coalesce(e.filed_day, e.date_of_assessment, (e.submitted_at at time zone 'Africa/Johannesburg')::date, e.date_of_call) as fday,
         engine_qa_code(coalesce(e.sales_agent_cb, e.employee_code)) as code, b.uploaded_at as b_at, b.file_name
    from qa_evaluations e left join batches b on b.batch_id = e.batch_id),
-- superseded (review MED-5): a later FULL export spans this filing day and does not carry the Record ID — retired. Its own column,
-- so Ops (which keeps rows PULSE does not score) drops exactly what PULSE drops for this reason and keeps the rest
q as (
  select q0.*, (q0.record_id not like '~%' and exists (
           select 1 from batches w
            where w.source_type = 'QA_EVALUATIONS' and w.owns_window and w.status = 'loaded'
              and w.uploaded_at > coalesce(q0.b_at, '-infinity'::timestamptz) and q0.fday between w.period_start and w.period_end)) as superseded
    from q0)
select q.fday as day, q.code as key, q.score_pct as s, case when q.record_id like '~%' then '' else q.record_id end as rid, coalesce(q.file_name, '') as f,
       coalesce(q.escalation, '') as dec, coalesce(nullif(q.coaching_category, ''), nullif(q.critical_fail, ''), '') as cat,
       coalesce(q.priority, '') as pri, coalesce(q.campaign, '') as camp, coalesce(q.dispute_count, 0) as dsp,
       coalesce(q.dispute_status, '') as dsp_st, coalesce(q.status, '') as st, engine_list_cb(q.code) as cb, q.src_seq as seq,
       (q.score_pct is not null and q.code is not null and not q.superseded) as ok, q.superseded,
       q.record_id, q.date_of_call, q.date_of_assessment, q.submitted_raw, q.sales_agent, q.sales_agent_cb, q.team_leader, q.qa_agent, q.score_raw,
       q.call_duration_raw, q.call_duration_sec, q.assessment_type, q.offense_number, q.escalation, q.coaching_category, q.critical_fail, q.qa_close_decision,
       q.call_id, q.coaching_sub, q.critical_sub, q.sla_deadline, q.ghl_opportunity_id, q.tl1_flag, q.tl2_flag, q.sm_reason, q.campaign, q.status, q.batch_id
  from q
 where q.fday is not null;

create or replace view engine_sales_day with (security_invoker = true) as
-- a row counts for its EFFECTIVE batch (engine_eff_batch): its own once that load finished, else the finished one it belonged to
-- before an unfinished load relabeled it — so a half-merged or abandoned file changes nothing (review HIGH-1)
-- each line counts for its own owner: owner_lines splits identical lines that carried different owners (as INGEST.bi does)
select d.day, engine_norm_name(ol.owner) as owner,
       coalesce(nullif(trim(l.case_number), ''), (select k from engine_rule_lists where list = 'uncased_unit_key' limit 1)) as unit,
       sum(l.charge_amount * ol.n) as charge, 'case'::text as u, engine_list_cb(ol.owner) as cb
  from (select distinct contract_create_date as day from bi_active_cases) d
  cross join lateral (
    select e.eb from bi_active_cases x
     cross join lateral (select engine_eff_batch(x.batch_id, x.prev_batch_id) as eb) e
     left join batches t on t.batch_id = e.eb
     where x.contract_create_date = d.day and e.eb is not null and trim(x.account_no) !~* '^applied filters'
       and upper(trim(coalesce(x.charge_code, ''))) not in (select k from engine_rule_lists where list = 'exclude_charge_codes')
       and trim(x.account_no) not in (select k from engine_rule_lists where list = 'exclude_accounts')
     order by coalesce(t.uploaded_at, x.loaded_at) desc, e.eb desc limit 1) n
  join bi_active_cases l on l.contract_create_date = d.day
  cross join lateral (select o.key as owner, o.value::numeric as n from jsonb_each_text(l.owner_lines) o where l.owner_lines is not null
                      union all select l.owner, coalesce(l.line_n, 1)::numeric where l.owner_lines is null) ol
 where engine_eff_batch(l.batch_id, l.prev_batch_id) = n.eb
   and trim(l.account_no) !~* '^applied filters'
   and upper(trim(coalesce(l.charge_code, ''))) not in (select k from engine_rule_lists where list = 'exclude_charge_codes')
   and trim(l.account_no) not in (select k from engine_rule_lists where list = 'exclude_accounts')
 group by d.day, engine_norm_name(ol.owner), 3, engine_list_cb(ol.owner);

create or replace view engine_canc_rows with (security_invoker = true) as
select i.account_number || '|' || i.contract_number || '|' || to_char(i.deactivate_date, 'YYYY-MM-DD') as k,
       i.create_date as d, i.deactivate_date as dd, i.owner, coalesce(b.file_name, '') as f, i.account_number as a, i.case_number as c,
       coalesce(i.charge_amount_ex, 0) as x, engine_list_cb(i.owner) as cb,
       (i.owner is not null and trim(i.account_number) !~* '^applied filters'
        and upper(trim(coalesce(i.charge_code, ''))) not in (select k from engine_rule_lists where list = 'exclude_charge_codes')
        and trim(i.account_number) not in (select k from engine_rule_lists where list = 'exclude_accounts')
        and not sup.superseded) as ok, sup.superseded,
       i.contract_number, i.contract_status, i.account_name, i.consultant, i.product_bundle, i.merged_bundle, i.marketing_type, i.charge_code, i.batch_id,
       i.deactivate_date as deactivate_raw, i.create_date as create_raw
  from sf_inactive i
  left join batches b on b.batch_id = i.batch_id
  -- superseded (review MED-5): a later pull's deactivation window covers it and the pull does not carry it — reversed
  cross join lateral (select exists (
         select 1 from batches w
          where w.source_type = 'SF_INACTIVE' and w.owns_window and w.status = 'loaded'
            and w.uploaded_at > coalesce(b.uploaded_at, '-infinity'::timestamptz) and i.deactivate_date between w.period_start and w.period_end) as superseded) sup
 where i.create_date is not null;

create or replace view engine_calls_day with (security_invoker = true) as
select x.call_day as day, x.agent_key as key, (x.r ->> 'talk')::bigint as talk, (x.r ->> 'calls')::int as calls, (x.r ->> 'ans')::int as ans,
       (x.r ->> 'opt')::int as opt, (x.r ->> 'saleD')::int as sale_d, engine_list_cb(x.agent_key) as cb
  from (select f.call_day, f.agent_key,
               vici_fuller(jsonb_build_object('talk', f.talk, 'calls', f.calls, 'ans', f.ans, 'opt', f.opt, 'saleD', f.sale_d)
                           order by coalesce(b.uploaded_at, '-infinity'::timestamptz), f.batch_id) as r
          from vici_file_day f left join batches b on b.batch_id = f.batch_id
         where engine_batch_done(f.batch_id)   -- an unfinished or abandoned file's agent-days are not folded in (review HIGH-1)
         group by f.call_day, f.agent_key) x;

-- the cases closed in the asked days whose closure is the FIRST counted one for the case (review MED-3: the day filter
-- reaches the scan — sf_closed_cases (closed_day) — and the earlier-closure check is one PK probe per row, never a DISTINCT
-- over the whole table); only the four fields PULSE reads, plus the identity (review SEC LOW-3)
create or replace view engine_closed with (security_invoker = true) as
select c.case_number, coalesce(c.case_owner, '') as owner, coalesce(c.status, '') as status,
       coalesce(to_char((c.opened_at at time zone 'Africa/Johannesburg')::date, 'YYYY-MM-DD'), '') as opened,
       c.closed_day as d, engine_list_cb(nullif(c.case_owner, '')) as cb
  from sf_closed_cases c
 where engine_eff_batch(c.batch_id, c.prev_batch_id) is not null
   and not exists (select 1 from sf_closed_cases e
                    where e.case_number = c.case_number and e.closed_at < c.closed_at
                      and engine_eff_batch(e.batch_id, e.prev_batch_id) is not null);

create or replace view engine_upload_receipts with (security_invoker = true) as
select u.id, u.file_name, u.source, u.status,
       case when u.status = 'loaded' then 'in'
            when u.status = 'failed' and coalesce(u.error, '') like 'duplicate of%' then 'duplicate'
            when u.status = 'failed' then 'refused'
            when u.status = 'received' then 'incomplete'
            when u.status in ('loading', 'validated', 'transforming') and coalesce(u.validated_at, u.received_at) < now() - interval '30 minutes' then 'incomplete'
            else 'loading' end as state,
       u.sha256, u.bytes, u.rows_in, u.rows_loaded, u.rows_rejected, u.span_from, u.span_to, u.uploaded_by, u.received_at, u.loaded_at, u.error,
       (u.received_at at time zone 'Africa/Johannesburg')::date as day
  from upload_files u;

comment on view engine_att_day is 'S.att[day][key] = status for call_agent rows (spec 017 data-model.md). All employee types are delivered for Ops.';
comment on view engine_qa_day is 'S.evals[day][key] = [{s,rid,f,dec,cat,pri,camp,dsp,dspSt,st}] (spec 017 data-model.md).';
comment on view engine_sales_day is 'S.sales[day][owner].a[unit] = charge (ex-VAT, exact numeric); u = case (spec 017 data-model.md).';
comment on view engine_canc_rows is 'S.cancRows[k] = {d,dd,owner,f,a,c,x} (spec 017 data-model.md).';
comment on view engine_calls_day is 'S.calls[day][key] = {talk,calls,ans,opt,saleD,v:1}; S.viciDays = its distinct days (spec 017 data-model.md).';
comment on view engine_closed is 'S.closedcases.rows[case_number] = {owner,status,opened,d} — the first closure of each case (spec 017 data-model.md).';
comment on view engine_upload_receipts is 'The Upload Station receipts: state in | duplicate | refused | incomplete | loading (spec 017 data-model.md).';

-- A STATEMENT TIMEOUT FOR THE LAKE READS (review SEC LOW-2). PostgREST runs its db-pre-request function first, in the SAME
-- transaction as the request, so a SET LOCAL there bounds the read that follows. Only engine_* reads are bounded (8 s: a month
-- of any view answers in well under that); RPCs — the merges, with their own slice-halving on timeout — keep the role's own.
create or replace function lake_pre_request() returns void
language plpgsql stable as $$
begin
  if coalesce(current_setting('request.path', true), '') ~ '^/(rest/v1/)?engine_' then
    perform set_config('statement_timeout', '8s', true);
  end if;
end $$;
revoke execute on function lake_pre_request() from public, anon, authenticated;
grant execute on function lake_pre_request() to authenticator, service_role;
-- tell PostgREST to call it — unless the project already names another pre-request function (then say so, change nothing)
do $$
declare cur text;
begin
  select substring(cfg from '^pgrst\.db_pre_request=(.*)$') into cur
    from pg_db_role_setting s join pg_roles r on r.oid = s.setrole, unnest(s.setconfig) cfg
   where r.rolname = 'authenticator' and cfg like 'pgrst.db_pre_request=%' limit 1;
  if cur is null or cur = 'public.lake_pre_request' then
    execute 'alter role authenticator set pgrst.db_pre_request = ''public.lake_pre_request''';
    perform pg_notify('pgrst', 'reload config');
  else
    raise notice 'migration-057: PostgREST already runs pre-request % — lake_pre_request NOT installed; call it from there', cur;
  end if;
end $$;

revoke all on engine_att_day, engine_qa_day, engine_sales_day, engine_canc_rows, engine_calls_day, engine_closed, engine_upload_receipts from public, anon, authenticated;
grant select on engine_att_day, engine_qa_day, engine_sales_day, engine_canc_rows, engine_calls_day, engine_closed, engine_upload_receipts to service_role;
revoke execute on function vici_fuller_step(jsonb, jsonb), vici_fuller(jsonb), engine_list_cb(text) from public, anon, authenticated;
grant execute on function vici_fuller_step(jsonb, jsonb), vici_fuller(jsonb), engine_list_cb(text) to service_role;

-- ==== ROLLBACK (by hand, BEFORE migration-056's rollback; uncomment and run) ====
-- drop view if exists engine_att_day, engine_qa_day, engine_sales_day, engine_canc_rows, engine_calls_day, engine_closed, engine_upload_receipts;
-- alter role authenticator reset pgrst.db_pre_request;   -- only if it names public.lake_pre_request
-- notify pgrst, 'reload config';
-- drop function if exists lake_pre_request();
-- drop aggregate if exists vici_fuller(jsonb);
-- drop function if exists vici_fuller_step(jsonb, jsonb), engine_list_cb(text);
