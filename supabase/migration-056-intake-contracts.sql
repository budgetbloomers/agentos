-- migration-056-intake-contracts.sql — EVERY UPLOAD STATION FILE THROUGH THE LAKE (Spec Kit 017, Stage 1, T003)
--
-- Nick, 2026-10-08: "I want the files to be uploaded in the upload station, taking to supabase to through the data rake
-- etc, why are we doing so many checks, why are there so many failures". Four sources already had an in-page Rake
-- contract (migration-042: open/closed cases, BI, ViciDial). This adds the other three the dashboards need —
-- ATTENDANCE, QA_EVALUATIONS and SF_INACTIVE (cancellations) — and makes the merges carry every rule PULSE applies at
-- ingest today, so the engine views (migration-057) can hand the page EXACTLY the S.* stores it reads now.
--
-- THE LAKE KEEPS FACTS; THE VIEWS APPLY THE RULES. A merge rejects only a row it cannot key. Everything a consumer
-- decides (call agents only, test rows out, the newest file owns its days, a full QA export retires what it no longer
-- carries, the fuller ViciDial day wins) is decided in 057's views from facts kept here — so Ops (which keeps every
-- employee type) and PULSE (call agents only) read one table, and nothing is ever deleted to express a rule.
--
-- WHAT CHANGES FOR THE LIVE PATH: nothing a person sees. The BI and ViciDial contracts keep their columns; the BI merge
-- gains line_n (an identical charge line twice in one file is two charges — the page sums them, the natural key kept
-- one); the ViciDial merge stores status upper-case (the rule book's record key) and builds the per-file agent-day
-- aggregate the fuller-day rule needs. rake_page_begin refuses CallX in words. rake_page_finish records the file's span.
--
-- NOT APPLIED. Applied only with Nick's go-ahead (tasks.md T008+): node tools/apply-migration.mjs supabase/migration-056-intake-contracts.sql
-- Safe to run twice. A ROLLBACK section is at the end (commented out; run 057's first).

-- ---- 0. the rule lists the views apply — the operative copy of MTD_RULES (verify-intake-017 S16 fails on drift) ----
create table if not exists engine_rule_lists (
  list text not null,
  k    text not null,
  v    text,
  primary key (list, k)
);
comment on table engine_rule_lists is 'Rule-book lists the 017 engine views apply, mirrored from PULSE MTD_RULES (nicks_code/index.html) and specs/mtd_engine_rules.json. Change all copies together; verify-intake-017 S16 fails on drift.';
alter table engine_rule_lists enable row level security;
delete from engine_rule_lists where list in ('exclude_charge_codes', 'exclude_accounts', 'qa_code_corrections', 'vici_non_agent_users', 'vici_non_agent_patterns',
  'vici_no_contact', 'attendance_employee_type', 'uncased_unit_key', 'vici_talk_from');
insert into engine_rule_lists (list, k, v) values
  ('exclude_charge_codes', 'TESTRR', 'test charge lines (spec §2)'),
  ('exclude_accounts', '622622', 'internal test account (spec §2)'),
  ('qa_code_corrections', 'CB207', 'CB219'), ('qa_code_corrections', 'CB216', 'CB229'), ('qa_code_corrections', 'CB210', 'CB222'),
  ('qa_code_corrections', 'CB209', 'CB221'), ('qa_code_corrections', 'CB212', 'CB225'), ('qa_code_corrections', 'CB208', 'CB220'),
  ('qa_code_corrections', 'CB214', 'CB227'), ('qa_code_corrections', 'CB215', 'CB228'), ('qa_code_corrections', 'CB233', 'CB413'),
  ('vici_non_agent_users', 'VDAD', null), ('vici_non_agent_users', 'VDCL', null), ('vici_non_agent_users', 'VDLB', null),
  ('vici_non_agent_users', 'CBT001', null), ('vici_non_agent_users', 'CBT003', null), ('vici_non_agent_users', 'CBT005', null),
  ('vici_non_agent_users', 'CBT007', null), ('vici_non_agent_users', '9027', null),
  ('vici_non_agent_patterns', '^CBT\d+$', null), ('vici_non_agent_patterns', '^TRAINING ?\d*$', null), ('vici_non_agent_patterns', '^AGENT ?TEST$', null),
  ('vici_non_agent_patterns', '^\d{3,5}$', null), ('vici_non_agent_patterns', '^VD[A-Z]{2}$', null),
  ('vici_no_contact', 'N', null), ('vici_no_contact', 'NA', null), ('vici_no_contact', 'B', null), ('vici_no_contact', 'AB', null), ('vici_no_contact', 'A', null),
  ('vici_no_contact', 'VM', null), ('vici_no_contact', 'DC', null), ('vici_no_contact', 'DNE', null), ('vici_no_contact', 'DROP', null), ('vici_no_contact', 'PDROP', null),
  ('vici_no_contact', 'TIMEOT', null), ('vici_no_contact', 'INCALL', null), ('vici_no_contact', 'UC', null), ('vici_no_contact', 'UCNUM', null), ('vici_no_contact', 'DA', null),
  ('vici_no_contact', 'FAIL', null), ('vici_no_contact', 'DUPL', null),
  ('attendance_employee_type', 'Call Agent', 'only call agents carry shifts (spec §2); a blank type counts, as in the page'),
  ('uncased_unit_key', '~uncased', 'the pooled residual: GWP, never a sale'),
  ('vici_talk_from', 'all', 'talk = every row''s length_in_sec (contacted = reached rows only)');

-- ---- 1. facts the page reads that the lake never stored -------------------------------------------
alter table attendance     add column if not exists employee_code_raw text;
alter table qa_evaluations add column if not exists date_of_assessment date;
alter table qa_evaluations add column if not exists filed_day date;                 -- the page's filing day: assessment, else submitted, else call
alter table qa_evaluations add column if not exists priority text;
alter table qa_evaluations add column if not exists dispute_count numeric;
alter table qa_evaluations add column if not exists dispute_status text;
alter table qa_evaluations add column if not exists qa_close_decision text;
alter table qa_evaluations add column if not exists call_id text;
alter table qa_evaluations add column if not exists coaching_sub text;
alter table qa_evaluations add column if not exists critical_sub text;
alter table qa_evaluations add column if not exists sla_deadline text;
alter table qa_evaluations add column if not exists ghl_opportunity_id text;
alter table qa_evaluations add column if not exists tl1_flag boolean;
alter table qa_evaluations add column if not exists tl2_flag boolean;
alter table qa_evaluations add column if not exists sm_reason text;
alter table qa_evaluations add column if not exists score_raw text;
alter table qa_evaluations add column if not exists call_duration_raw text;
alter table qa_evaluations add column if not exists submitted_raw text;
alter table qa_evaluations add column if not exists pulse_ok boolean;               -- a date, a CB and a score: an evaluation PULSE counts
alter table qa_evaluations add column if not exists src_seq bigint;
alter table sf_inactive    add column if not exists case_number text;
alter table sf_inactive    add column if not exists charge_code text;
alter table sf_inactive    add column if not exists consultant text;
alter table sf_inactive    add column if not exists merged_bundle text;
alter table sf_inactive    add column if not exists src_seq bigint;
alter table bi_active_cases add column if not exists line_n integer not null default 1;   -- identical charge lines in ONE file: each is a charge
alter table upload_files   add column if not exists span_from date;                  -- the receipt: the days this file filed into
alter table upload_files   add column if not exists span_to date;
alter table batches        add column if not exists owns_window boolean not null default false;   -- the file is the whole record for [period_start, period_end]
alter table bi_active_cases add column if not exists owner_lines jsonb;    -- {owner: lines} when identical lines in one file carry DIFFERENT owners
alter table bi_active_cases add column if not exists prev_batch_id text;   -- the finished batch that held the row before an UNFINISHED load relabeled it
alter table sf_closed_cases add column if not exists prev_batch_id text;
comment on column bi_active_cases.prev_batch_id is 'Set when a load relabels the row while that load is unfinished: the views count the row for this batch until the relabeling load finishes (spec 017 review HIGH-1).';
comment on column bi_active_cases.owner_lines is 'Lines per raw Owner when identical charge lines in one file carry different owners: the views split the charge by it (spec 017 review LOW-6). Null otherwise.';
comment on column bi_active_cases.line_n is 'How many byte-identical lines of this charge the newest file carried. The natural key keeps one row; the page summed every line (spec 017).';
comment on column batches.owns_window is 'True when the file is the complete record for period_start..period_end: every SF_INACTIVE pull (its deactivation window) and a QA full export (its filing days). Rows of an older file inside the window are superseded in the 057 views; nothing is deleted.';

-- the per-FILE agent-day aggregate a ViciDial upload made: the unit the fuller-day rule compares (a union of calls is not the rule)
create table if not exists vici_file_day (
  batch_id  text   not null,
  call_day  date   not null,
  agent_key text   not null,      -- the page's key: the login, or the Agent List's CB when the list names the person differently
  talk      bigint not null default 0,
  calls     integer not null default 0,
  ans       integer not null default 0,
  opt       integer not null default 0,
  sale_d    integer not null default 0,
  primary key (batch_id, call_day, agent_key)
);
create index if not exists vici_file_day_day_idx on vici_file_day (call_day, agent_key);
alter table vici_file_day enable row level security;
comment on table vici_file_day is 'One row per ViciDial file per day per agent key, counted once per call (call_date|user|lead_id|status). engine_calls_day folds them in upload order: a later file replaces the day unless the stored one is fuller on BOTH talk and calls — INGEST.viciCalls verbatim.';

-- A BATCH COUNTS ONCE IT IS FINISHED (review HIGH-1): an in-page Rake batch only when 'loaded' (a tab that died mid-load,
-- or one still loading, counts for nothing); a batch some other path wrote whole (Ops /api/bi, lake-load) unless 'failed'.
create or replace function engine_batch_done(p_batch text) returns boolean
language sql stable as $$
  select case when p_batch is null then true
              when p_batch like 'rake:%' then exists (select 1 from batches where batch_id = p_batch and status = 'loaded')
              else not exists (select 1 from batches where batch_id = p_batch and status = 'failed') end;
$$;
-- the batch a row counts for now: its own when finished, else the finished one it held before ('' = a row with no batch), else none
create or replace function engine_eff_batch(p_batch text, p_prev text) returns text
language sql stable as $$
  select case when engine_batch_done(p_batch) then coalesce(p_batch, '') when p_prev is not null and engine_batch_done(p_prev) then p_prev end;
$$;

-- ---- 2. staging for the three new sources (all text, the page's own row number) -------------------
create unlogged table if not exists rake_stage_att (
  _seq bigint, attendance_date text, employee_code text, employee_name text, title text, employee_type text, department text,
  reports_to text, status_code text, status text);
create unlogged table if not exists rake_stage_qa (
  _seq bigint, record_id text, date_of_call text, date_of_assessment text, submitted_at text, status text, sales_agent text, sales_agent_cb text,
  team_leader text, campaign text, qa_agent text, score_pct text, escalation text, coaching_category text, critical_fail text, priority text,
  dispute_count text, dispute_status text, call_duration text, assessment_type text, offense_number text, qa_close_decision text, call_id text,
  coaching_sub text, critical_sub text, sla_deadline text, ghl_opportunity_id text, tl1_notes text, tl2_notes text, sm_reason text);
create unlogged table if not exists rake_stage_inactive (
  _seq bigint, account_number text, contract_status text, account_name text, contract_number text, owner text, create_date text,
  deactivate_date text, charge_amount text, charge_code text, product_bundle text, consultant text, case_number text, marketing_type text, merged_bundle text);
create index if not exists rake_stage_att_seq on rake_stage_att (_seq);
create index if not exists rake_stage_qa_seq on rake_stage_qa (_seq);
create index if not exists rake_stage_inactive_seq on rake_stage_inactive (_seq);
alter table rake_stage_att enable row level security;
alter table rake_stage_qa enable row level security;
alter table rake_stage_inactive enable row level security;

-- ---- 3. the page's identities, in SQL ------------------------------------------------------------
-- QA: 'CB' + the first run of digits of "Sales Agent CB" (zero padding kept), then the superseded-code table — QA rows only.
create or replace function engine_qa_code(p text) returns text
language sql stable as $$
  with c as (select 'CB' || substring(coalesce(p, '') from '(\d+)') as code)
  select coalesce((select r.v from engine_rule_lists r where r.list = 'qa_code_corrections' and r.k = c.code), c.code) from c where c.code is not null;
$$;
-- the page's normName: the BI owner key (lower, "- Panimax"/"Panimax" and any CB number removed, letters only)
create or replace function engine_norm_name(p text) returns text
language sql immutable as $$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(lower(coalesce(p, '')), '-\s*panimax', '', 'g'), 'panimax', '', 'g'), 'cb[\s-]*\d+', '', 'g'), '[^a-z]', '', 'g');
$$;
-- a ViciDial system / training / supervisor login (nonAgentUsers + nonAgentPatterns, case-insensitive)
create or replace function engine_vici_system(p_login text) returns boolean
language sql stable as $$
  select exists (select 1 from engine_rule_lists r where (r.list = 'vici_non_agent_users' and r.k = upper(trim(coalesce(p_login, ''))))
                                                     or (r.list = 'vici_non_agent_patterns' and trim(coalesce(p_login, '')) ~* r.k));
$$;
create or replace function engine_is_opt_in(p text) returns boolean
language sql immutable as $$ select position('insurance opt' in lower(coalesce(p, ''))) > 0 and position('no insurance' in lower(coalesce(p, ''))) = 0; $$;
create or replace function engine_is_sale_disp(p text) returns boolean
language sql immutable as $$
  select (position('sale' in lower(coalesce(p, ''))) > 0 and lower(coalesce(p, '')) not like 'no sale%' and position('after sales' in lower(coalesce(p, ''))) = 0)
      or lower(coalesce(p, '')) = 'saleinsoptin';
$$;

-- ---- 4. the merges: one slice of staging → the lake, the natural key wins --------------------------
-- ATTENDANCE: one row per employee-day; the later row wins inside a file, the newer file wins across files (Object.assign in
-- INGEST.attendance). The key is the page's: Employee Code upper-cased with every non-alphanumeric removed.
-- the slice is CHECKED (its loadable and rejected rows counted); nothing reaches the lake until rake_finish_att applies the whole file (review HIGH-1)
create or replace function rake_merge_att(p_batch text, p_from bigint, p_to bigint) returns table (merged bigint, rejected bigint)
language sql stable as $$
  select count(*) filter (where rake_date(attendance_date) is not null and regexp_replace(coalesce(employee_code, ''), '[^A-Za-z0-9]', '', 'g') <> ''),
         count(*) filter (where not (rake_date(attendance_date) is not null and regexp_replace(coalesce(employee_code, ''), '[^A-Za-z0-9]', '', 'g') <> ''))
    from rake_stage_att where _seq > p_from and _seq <= p_to;
$$;
create or replace function rake_apply_att(p_batch text) returns bigint
language plpgsql as $$
declare n bigint;
begin
  with src as (
    select _seq, rake_date(attendance_date) as attendance_date,
           nullif(upper(regexp_replace(coalesce(employee_code, ''), '[^A-Za-z0-9]', '', 'g')), '') as employee_code,
           nullif(trim(employee_code), '') as employee_code_raw, nullif(trim(employee_name), '') as employee_name, nullif(trim(title), '') as title,
           nullif(trim(employee_type), '') as employee_type, nullif(trim(department), '') as department, nullif(trim(reports_to), '') as reports_to,
           status_code, status
      from rake_stage_att),
  good as (select * from src where attendance_date is not null and employee_code is not null),
  ins as (
    insert into attendance (attendance_date, employee_code, employee_code_raw, employee_name, title, employee_type, department, reports_to, status_code, status, batch_id)
    select distinct on (attendance_date, employee_code) attendance_date, employee_code, employee_code_raw, employee_name, title, employee_type, department, reports_to,
           status_code, status, p_batch
      from good order by attendance_date, employee_code, _seq desc
    on conflict (attendance_date, employee_code) do update set employee_code_raw = excluded.employee_code_raw, employee_name = excluded.employee_name,
      title = excluded.title, employee_type = excluded.employee_type, department = excluded.department, reports_to = excluded.reports_to,
      status_code = excluded.status_code, status = excluded.status, batch_id = excluded.batch_id, loaded_at = now()
    returning 1)
  select count(*) into n from ins;
  return n;
end $$;

-- QA_EVALUATIONS: one row per Record ID (a row without one is keyed on its content). Inside a file the FIRST valid
-- occurrence wins (seenIds); across files the newer export wins and a re-dated evaluation MOVES (one row per ID).
-- Rows without a date, a CB or a score are kept for Ops and marked pulse_ok = false (PULSE never counted them).
-- the slice is CHECKED (its loadable and rejected rows counted); nothing reaches the lake until rake_finish_qa applies the whole file (review HIGH-1)
create or replace function rake_merge_qa(p_batch text, p_from bigint, p_to bigint) returns table (merged bigint, rejected bigint)
language sql stable as $$
  select count(*) filter (where nullif(trim(record_id), '') is not null or coalesce(rake_date(date_of_assessment), rake_date(left(trim(coalesce(submitted_at, '')), 10)), rake_date(date_of_call)) is not null),
         count(*) filter (where not (nullif(trim(record_id), '') is not null or coalesce(rake_date(date_of_assessment), rake_date(left(trim(coalesce(submitted_at, '')), 10)), rake_date(date_of_call)) is not null))
    from rake_stage_qa where _seq > p_from and _seq <= p_to;
$$;
create or replace function rake_apply_qa(p_batch text) returns bigint
language plpgsql as $$
declare n bigint;
begin
  with src as (
    select _seq, nullif(trim(record_id), '') as rid, rake_date(date_of_call) as doc, rake_date(date_of_assessment) as doa,
           rake_date(left(trim(coalesce(submitted_at, '')), 10)) as sub_day, rake_sf_ts_local(submitted_at) as submitted_ts, submitted_at as submitted_raw,
           status, nullif(trim(sales_agent), '') as sales_agent, nullif(trim(sales_agent_cb), '') as sales_agent_cb, engine_qa_code(sales_agent_cb) as code,
           nullif(trim(team_leader), '') as team_leader, campaign, nullif(trim(qa_agent), '') as qa_agent,
           rake_num(replace(coalesce(score_pct, ''), '%', '')) as score, score_pct as score_raw, escalation, coaching_category, critical_fail, priority,
           rake_num(dispute_count) as dispute_count, dispute_status, call_duration as call_duration_raw,
           case when call_duration ~ '^\s*\d+:\d{1,2}:\d{1,2}\s*$' then split_part(trim(call_duration), ':', 1)::int * 3600 + split_part(trim(call_duration), ':', 2)::int * 60 + split_part(trim(call_duration), ':', 3)::int
                when call_duration ~ '^\s*\d+:\d{1,2}\s*$' then split_part(trim(call_duration), ':', 1)::int * 60 + split_part(trim(call_duration), ':', 2)::int
                else trunc(rake_num(call_duration))::int end as call_duration_sec,
           nullif(trim(assessment_type), '') as assessment_type, nullif(trim(offense_number), '') as offense_number, nullif(trim(qa_close_decision), '') as qa_close_decision,
           nullif(trim(call_id), '') as call_id, nullif(trim(coaching_sub), '') as coaching_sub, nullif(trim(critical_sub), '') as critical_sub,
           nullif(trim(sla_deadline), '') as sla_deadline, nullif(trim(ghl_opportunity_id), '') as ghl_opportunity_id,
           coalesce(trim(tl1_notes), '') <> '' as tl1_flag, coalesce(trim(tl2_notes), '') <> '' as tl2_flag, left(sm_reason, 140) as sm_reason
      from rake_stage_qa),
  dated as (select s.*, coalesce(s.doa, s.sub_day, s.doc) as filed_day from src s),
  keyed as (
    select d.*, (d.filed_day is not null and d.code is not null and d.score is not null) as pulse_ok,
           coalesce(d.rid, '~' || md5(concat_ws('|', d.filed_day, d.code, d.score, d.escalation, coalesce(d.coaching_category, d.critical_fail), d.campaign,
             row_number() over (partition by d.filed_day, d.code, d.score, d.escalation, coalesce(d.coaching_category, d.critical_fail), d.campaign order by d._seq)))) as k
      from dated d where d.rid is not null or d.filed_day is not null),
  firsts as (select distinct on (k) * from keyed order by k, pulse_ok desc, _seq),
  ins as (
    insert into qa_evaluations (record_id, date_of_call, date_of_assessment, filed_day, submitted_at, submitted_raw, status, sales_agent, sales_agent_cb, employee_code,
      team_leader, campaign, qa_agent, score_pct, score_raw, call_duration_sec, call_duration_raw, assessment_type, offense_number, coaching_category, critical_fail,
      escalation, priority, dispute_count, dispute_status, qa_close_decision, call_id, coaching_sub, critical_sub, sla_deadline, ghl_opportunity_id,
      tl1_flag, tl2_flag, sm_reason, pulse_ok, src_seq, batch_id)
    select k, doc, doa, filed_day, submitted_ts, submitted_raw, status, sales_agent, sales_agent_cb, code, team_leader, campaign, qa_agent, score, score_raw,
           call_duration_sec, call_duration_raw, assessment_type, offense_number, coaching_category, critical_fail, escalation, priority, dispute_count, dispute_status,
           qa_close_decision, call_id, coaching_sub, critical_sub, sla_deadline, ghl_opportunity_id, tl1_flag, tl2_flag, sm_reason, pulse_ok, _seq, p_batch
      from firsts
    on conflict (record_id) do update set date_of_call = excluded.date_of_call, date_of_assessment = excluded.date_of_assessment, filed_day = excluded.filed_day,
      submitted_at = excluded.submitted_at, submitted_raw = excluded.submitted_raw, status = excluded.status, sales_agent = excluded.sales_agent,
      sales_agent_cb = excluded.sales_agent_cb, employee_code = excluded.employee_code, team_leader = excluded.team_leader, campaign = excluded.campaign,
      qa_agent = excluded.qa_agent, score_pct = excluded.score_pct, score_raw = excluded.score_raw, call_duration_sec = excluded.call_duration_sec,
      call_duration_raw = excluded.call_duration_raw, assessment_type = excluded.assessment_type, offense_number = excluded.offense_number,
      coaching_category = excluded.coaching_category, critical_fail = excluded.critical_fail, escalation = excluded.escalation, priority = excluded.priority,
      dispute_count = excluded.dispute_count, dispute_status = excluded.dispute_status, qa_close_decision = excluded.qa_close_decision, call_id = excluded.call_id,
      coaching_sub = excluded.coaching_sub, critical_sub = excluded.critical_sub, sla_deadline = excluded.sla_deadline, ghl_opportunity_id = excluded.ghl_opportunity_id,
      tl1_flag = excluded.tl1_flag, tl2_flag = excluded.tl2_flag, sm_reason = excluded.sm_reason, pulse_ok = excluded.pulse_ok, src_seq = excluded.src_seq,
      batch_id = excluded.batch_id, loaded_at = now()
      where qa_evaluations.batch_id is distinct from excluded.batch_id or (not coalesce(qa_evaluations.pulse_ok, false) and excluded.pulse_ok)
    returning 1)
  select count(*) into n from ins;
  return n;
end $$;

-- SF_INACTIVE (cancellations): keyed account | contract | deactivation day; the first occurrence in a file wins; the test
-- account and charge code, the footer, a row with no deactivation (still active) or no create date are not cancellations.
-- the slice is CHECKED (its loadable and rejected rows counted); nothing reaches the lake until rake_finish_inactive applies the whole file (review HIGH-1)
create or replace function rake_merge_inactive(p_batch text, p_from bigint, p_to bigint) returns table (merged bigint, rejected bigint)
language sql stable as $$
  select count(*) filter (where trim(coalesce(account_number, '')) <> '' and trim(coalesce(account_number, '')) !~* '^applied filters' and rake_date(deactivate_date) is not null and rake_date(create_date) is not null and upper(trim(coalesce(charge_code, ''))) not in (select k from engine_rule_lists where list = 'exclude_charge_codes') and trim(coalesce(account_number, '')) not in (select k from engine_rule_lists where list = 'exclude_accounts')),
         count(*) filter (where not (trim(coalesce(account_number, '')) <> '' and trim(coalesce(account_number, '')) !~* '^applied filters' and rake_date(deactivate_date) is not null and rake_date(create_date) is not null and upper(trim(coalesce(charge_code, ''))) not in (select k from engine_rule_lists where list = 'exclude_charge_codes') and trim(coalesce(account_number, '')) not in (select k from engine_rule_lists where list = 'exclude_accounts')))
    from rake_stage_inactive where _seq > p_from and _seq <= p_to;
$$;
create or replace function rake_apply_inactive(p_batch text) returns bigint
language plpgsql as $$
declare n bigint;
begin
  with src as (
    select _seq, trim(coalesce(account_number, '')) as acc, coalesce(trim(contract_number), '') as contract, rake_date(deactivate_date) as dd, rake_date(create_date) as cd,
           nullif(trim(owner), '') as owner, rake_num(charge_amount) as charge, upper(trim(coalesce(charge_code, ''))) as code_u, nullif(trim(charge_code), '') as charge_code,
           nullif(trim(case_number), '') as case_number, nullif(trim(contract_status), '') as contract_status, nullif(trim(account_name), '') as account_name,
           nullif(trim(product_bundle), '') as product_bundle, nullif(trim(consultant), '') as consultant, nullif(trim(marketing_type), '') as marketing_type,
           nullif(trim(merged_bundle), '') as merged_bundle
      from rake_stage_inactive),
  good as (
    select * from src
     where acc <> '' and acc !~* '^applied filters' and dd is not null and cd is not null
       and code_u not in (select k from engine_rule_lists where list = 'exclude_charge_codes')
       and acc not in (select k from engine_rule_lists where list = 'exclude_accounts')),
  firsts as (select distinct on (acc, contract, dd) * from good order by acc, contract, dd, _seq),
  ins as (
    insert into sf_inactive (account_number, contract_number, deactivate_date, create_date, contract_status, account_name, owner, employee_code, charge_amount_ex,
      product_bundle, marketing_type, case_number, charge_code, consultant, merged_bundle, src_seq, batch_id)
    select f.acc, f.contract, f.dd, f.cd, f.contract_status, f.account_name, f.owner, m.cb, f.charge, f.product_bundle, f.marketing_type, f.case_number, f.charge_code,
           f.consultant, f.merged_bundle, f._seq, p_batch
      from firsts f left join rake_owner_map m on m.key = norm_owner(f.owner)
     where f.owner is not null                                        -- the page claims the key but stores nothing without an owner
    on conflict (account_number, contract_number, deactivate_date) do update set create_date = excluded.create_date, contract_status = excluded.contract_status,
      account_name = excluded.account_name, owner = excluded.owner, employee_code = coalesce(excluded.employee_code, sf_inactive.employee_code),
      charge_amount_ex = excluded.charge_amount_ex, product_bundle = excluded.product_bundle, marketing_type = excluded.marketing_type, case_number = excluded.case_number,
      charge_code = excluded.charge_code, consultant = excluded.consultant, merged_bundle = excluded.merged_bundle, src_seq = excluded.src_seq, batch_id = excluded.batch_id, loaded_at = now()
      where sf_inactive.batch_id is distinct from excluded.batch_id
    returning 1)
  select count(*) into n from ins;
  return n;
end $$;

-- BI: migration-030's merge, plus line_n back to 1 on every write (rake_finish_bi counts this file's identical lines)
create or replace function rake_merge_bi(p_batch text, p_from bigint, p_to bigint) returns table (merged bigint, rejected bigint)
language plpgsql as $$
declare n bigint; r bigint;
begin
  with src as (
    select rake_idish(account_no) as account_no, rake_date(contract_create_date) as contract_create_date, nullif(trim(owner), '') as owner,
           rake_num(charge_amount) as charge_amount, nullif(trim(charge_code), '') as charge_code, nullif(trim(contract_status), '') as contract_status,
           rake_idish(contract_number) as contract_number, rake_idish(case_number) as case_number, nullif(trim(account_name), '') as account_name,
           nullif(trim(consultant), '') as consultant, nullif(trim(product_bundle), '') as product_bundle, nullif(trim(merged_bundle), '') as merged_bundle,
           nullif(trim(sales_vertical), '') as sales_vertical
      from rake_stage_bi where _seq > p_from and _seq <= p_to),
  good as (select s.*, m.cb from src s left join rake_owner_map m on m.key = norm_owner(s.owner) where s.account_no is not null and s.contract_create_date is not null and s.charge_amount is not null),
  ins as (
    insert into bi_active_cases (account_no, contract_create_date, owner, cb, charge_amount, charge_code, contract_status, contract_number, case_number, account_name, consultant, product_bundle, merged_bundle, sales_vertical, line_n, batch_id)
    select distinct on (case_number, account_no, coalesce(contract_number, ''), coalesce(charge_code, ''), charge_amount, contract_create_date)
           account_no, contract_create_date, owner, cb, charge_amount, charge_code, contract_status, contract_number, case_number, account_name, consultant, product_bundle, merged_bundle, sales_vertical, 1, p_batch
      from good order by case_number, account_no, coalesce(contract_number, ''), coalesce(charge_code, ''), charge_amount, contract_create_date
    on conflict (case_number, account_no, coalesce(contract_number, ''), coalesce(charge_code, ''), charge_amount, contract_create_date) do update set
      owner = excluded.owner, cb = coalesce(excluded.cb, bi_active_cases.cb), contract_status = excluded.contract_status, account_name = excluded.account_name, consultant = excluded.consultant,
      product_bundle = excluded.product_bundle, merged_bundle = excluded.merged_bundle, sales_vertical = excluded.sales_vertical, line_n = 1, owner_lines = null,
      prev_batch_id = case when bi_active_cases.batch_id is not distinct from excluded.batch_id then bi_active_cases.prev_batch_id
                           when engine_batch_done(bi_active_cases.batch_id) then bi_active_cases.batch_id else bi_active_cases.prev_batch_id end,
      batch_id = excluded.batch_id
    returning 1)
  select (select count(*) from ins), (select count(*) from src) - (select count(*) from good) into n, r;
  return query select n, r;
end $$;

-- VICIDIAL: migration-028's merge with status upper-cased (the record key call_date|user|lead_id|status the rule book names),
-- plus this file's agent-day aggregate, counted once per call: a call this batch already merged (an earlier slice, or the
-- same file reloaded from another tab) is not counted again; system/training logins and blank logins are out; a negative
-- length is zero; the Agent List's CB replaces the login when the list names the person differently (INGEST.viciCalls identify()).
create or replace function rake_merge_vici(p_batch text, p_from bigint, p_to bigint) returns table (merged bigint, rejected bigint)
language plpgsql as $$
declare n bigint; r bigint; a bigint;
  talk_all boolean := coalesce((select k from engine_rule_lists where list = 'vici_talk_from' limit 1), 'all') = 'all';
begin
  with src as (
    select _seq, rake_sf_ts_local(call_date) as call_date, coalesce(nullif(trim(agent_login), ''), '') as agent_login, coalesce(nullif(trim(lead_id), ''), '') as lead_id,
           upper(coalesce(nullif(trim(status), ''), '')) as status, nullif(trim(full_name), '') as full_name, nullif(trim(user_group), '') as user_group,
           nullif(trim(campaign_id), '') as campaign_id, rake_num(length_in_sec) as secs, nullif(trim(status_name), '') as status_name
      from rake_stage_vici where _seq > p_from and _seq <= p_to),
  good as (select * from src where call_date is not null),
  firsts as (select distinct on (call_date, agent_login, lead_id, status) * from good order by call_date, agent_login, lead_id, status, _seq),
  fresh as (
    select f.* from firsts f
     where f.agent_login <> ''
       and not exists (select 1 from vici_calls v where v.call_date = f.call_date and v.agent_login = f.agent_login and v.lead_id = f.lead_id and upper(v.status) = f.status and v.batch_id = p_batch)),
  per as (
    select (call_date at time zone 'Africa/Johannesburg')::date as call_day, agent_login, coalesce(full_name, '') as full_name,
           sum(case when talk_all or status not in (select k from engine_rule_lists where list = 'vici_no_contact') then greatest(trunc(coalesce(secs, 0)), 0) else 0 end)::bigint as talk,
           count(*)::int as calls,
           count(*) filter (where status not in (select k from engine_rule_lists where list = 'vici_no_contact'))::int as ans,
           count(*) filter (where engine_is_opt_in(status_name))::int as opt,
           count(*) filter (where engine_is_sale_disp(status_name))::int as sale_d
      from fresh group by 1, 2, 3),
  om as materialized (select key, cb from rake_owner_map),
  lc as materialized (select distinct norm_cb(employee_code) as cb from agent_list_current),
  keyed as (
    select p.*, case when nm.cb is not null and nm.cb is distinct from (case when p.agent_login ~* '^CB\d+$' then lc.cb else lm.cb end) then nm.cb else p.agent_login end as agent_key
      from per p
      left join om nm on nm.key = norm_owner(nullif(p.full_name, ''))
      left join lc on p.agent_login ~* '^CB\d+$' and lc.cb = norm_cb(p.agent_login)
      left join om lm on p.agent_login !~* '^CB\d+$' and lm.key = norm_owner(p.agent_login)
     where not engine_vici_system(p.agent_login)),
  agg as (
    insert into vici_file_day (batch_id, call_day, agent_key, talk, calls, ans, opt, sale_d)
    select p_batch, call_day, agent_key, sum(talk), sum(calls), sum(ans), sum(opt), sum(sale_d) from keyed group by 2, 3
    on conflict (batch_id, call_day, agent_key) do update set talk = vici_file_day.talk + excluded.talk, calls = vici_file_day.calls + excluded.calls,
      ans = vici_file_day.ans + excluded.ans, opt = vici_file_day.opt + excluded.opt, sale_d = vici_file_day.sale_d + excluded.sale_d
    returning 1),
  -- a call stored before 056 with its status in another case ('sale') is THIS call ('SALE'): relabel it, never insert a twin (review LOW-6)
  relabel as (
    update vici_calls v set batch_id = p_batch, call_day = (f.call_date at time zone 'Africa/Johannesburg')::date, full_name = f.full_name, user_group = f.user_group,
           campaign_id = f.campaign_id, length_in_sec = coalesce(f.secs, 0)::int, status_name = f.status_name
      from firsts f
     where v.call_date = f.call_date and v.agent_login = f.agent_login and v.lead_id = f.lead_id and v.status <> f.status and upper(v.status) = f.status
    returning 1),
  ins as (
    insert into vici_calls (call_date, call_day, agent_login, lead_id, status, full_name, user_group, campaign_id, length_in_sec, status_name, employee_code, batch_id)
    select call_date, (call_date at time zone 'Africa/Johannesburg')::date, agent_login, lead_id, status, full_name, user_group, campaign_id, coalesce(secs, 0)::int, status_name,
           case when upper(regexp_replace(agent_login, '[^A-Za-z0-9]', '', 'g')) ~ '^CB\d+$' then upper(regexp_replace(agent_login, '[^A-Za-z0-9]', '', 'g')) else null end, p_batch
      from firsts f
     where not exists (select 1 from vici_calls v where v.call_date = f.call_date and v.agent_login = f.agent_login and v.lead_id = f.lead_id and v.status <> f.status and upper(v.status) = f.status)
    on conflict (call_date, agent_login, lead_id, status) do update set call_day = excluded.call_day, full_name = excluded.full_name, user_group = excluded.user_group,
      campaign_id = excluded.campaign_id, length_in_sec = excluded.length_in_sec, status_name = excluded.status_name, employee_code = excluded.employee_code, batch_id = excluded.batch_id
    returning 1)
  select (select count(*) from ins) + (select count(*) from relabel), (select count(*) from src) - (select count(*) from good), (select count(*) from agg) into n, r, a;
  return query select n, r;
end $$;

-- CLOSED CASES: migration-029's merge verbatim, plus prev_batch_id (review HIGH-1)
create or replace function rake_merge_sf_closed(p_batch text, p_from bigint, p_to bigint) returns table (merged bigint, rejected bigint)
language plpgsql as $$
declare n bigint; r bigint;
begin
  with src as (
    select rake_idish(case_number) as case_number, rake_sf_ts_local(closed_at) as closed_ts, nullif(trim(case_id), '') as case_id,
           rake_sf_ts_local(opened_at) as opened_at, nullif(trim(disposition), '') as disposition, nullif(trim(status), '') as status,
           rake_num(age_hours) as age_hours, rake_idish(account_number) as account_number, nullif(trim(account_name), '') as account_name,
           nullif(trim(case_owner), '') as case_owner
      from rake_stage_sf_closed where _seq > p_from and _seq <= p_to),
  good as (
    select *, (closed_ts at time zone 'Africa/Johannesburg')::date as closed_day,
           ((closed_ts at time zone 'Africa/Johannesburg')::date::timestamp at time zone 'UTC') as closed_at
      from src where closed_ts is not null and case_number is not null),
  ins as (
    insert into sf_closed_cases (case_number, closed_at, closed_ts, closed_day, case_id, opened_at, disposition, status, age_hours, account_number, account_name, case_owner, employee_code, batch_id)
    select distinct on (case_number, closed_at) case_number, closed_at, closed_ts, closed_day, case_id, opened_at, disposition, status, age_hours,
           account_number, account_name, case_owner, rake_owner_cb(case_owner), p_batch
      from good order by case_number, closed_at, closed_ts desc
    on conflict (case_number, closed_at) do update set closed_ts = excluded.closed_ts, closed_day = excluded.closed_day, case_id = excluded.case_id,
      opened_at = excluded.opened_at, disposition = excluded.disposition, status = excluded.status, age_hours = excluded.age_hours,
      account_number = excluded.account_number, account_name = excluded.account_name, case_owner = excluded.case_owner,
      employee_code = coalesce(excluded.employee_code, sf_closed_cases.employee_code), 
      prev_batch_id = case when sf_closed_cases.batch_id is not distinct from excluded.batch_id then sf_closed_cases.prev_batch_id
                           when engine_batch_done(sf_closed_cases.batch_id) then sf_closed_cases.batch_id else sf_closed_cases.prev_batch_id end,
      batch_id = excluded.batch_id, loaded_at = now()
    returning 1)
  select (select count(*) from ins), (select count(*) from src) - (select count(*) from good) into n, r;
  return query select n, r;
end $$;

-- ---- 5. after the last slice: the file's span (its receipt), the window it owns, and BI's identical lines ----
-- Each runs inside rake_page_finish, while staging still holds the whole file.
create or replace function rake_finish_span(p_file uuid, p_batch text, p_from date, p_to date, p_window_from date, p_window_to date, p_owns boolean)
returns void language sql as $$
  update upload_files set span_from = p_from, span_to = p_to where id = p_file;
  update batches set period_start = p_window_from, period_end = p_window_to, owns_window = coalesce(p_owns, false) where batch_id = p_batch;
$$;
create or replace function rake_finish_att(p_file uuid, p_batch text) returns void language plpgsql as $$
declare lo date; hi date;
begin
  perform rake_apply_att(p_batch);   -- the whole file at once: never half in
  select min(attendance_date), max(attendance_date) into lo, hi from attendance where batch_id = p_batch;
  perform rake_finish_span(p_file, p_batch, lo, hi, lo, hi, false);
end $$;
create or replace function rake_finish_qa(p_file uuid, p_batch text) returns void language plpgsql as $$
declare lo date; hi date; full_export boolean;
begin
  perform rake_apply_qa(p_batch);   -- the whole file at once: never half in
  select min(filed_day), max(filed_day) into lo, hi from qa_evaluations where batch_id = p_batch and pulse_ok;
  select file_name ~* 'full[-_ ]?export' into full_export from upload_files where id = p_file;
  perform rake_finish_span(p_file, p_batch, lo, hi, lo, hi, coalesce(full_export, false));   -- a FULL export is the whole record for its filing days
end $$;
create or replace function rake_finish_inactive(p_file uuid, p_batch text) returns void language plpgsql as $$
declare lo date; hi date; wlo date; whi date;
begin
  perform rake_apply_inactive(p_batch);   -- the whole file at once: never half in
  select min(create_date), max(create_date), min(deactivate_date), max(deactivate_date) into lo, hi, wlo, whi from sf_inactive where batch_id = p_batch;
  perform rake_finish_span(p_file, p_batch, lo, hi, wlo, whi, true);   -- every pull owns its deactivation window: a stored cancellation it omits was reversed
end $$;
create or replace function rake_finish_bi(p_file uuid, p_batch text) returns void language plpgsql as $$
declare lo date; hi date;
begin
  -- UNCASED LINES (review HIGH-2). A NULL Case Number never conflicts on the natural key, so a slice boundary or a Resume
  -- (which re-merges from row 0) inserted the same line twice. They are rebuilt here from the whole staged file: one row
  -- per identical line, carrying how many times the file repeats it and, when the repeats carry different owners, the
  -- count per owner — INGEST.bi adds every line to its own owner. No index changes (the live key is untouched).
  delete from bi_active_cases where batch_id = p_batch and case_number is null;
  with good as (
    select _seq, account_no, contract_number, charge_code, charge_amount, contract_create_date, owner, contract_status, account_name, consultant,
           product_bundle, merged_bundle, sales_vertical,
           concat_ws(chr(31), coalesce(account_no, ''), coalesce(contract_number, ''), coalesce(charge_code, ''), coalesce(charge_amount, ''), coalesce(contract_create_date, '')) as gk
      from rake_stage_bi
     where nullif(trim(coalesce(case_number, '')), '') is null
       and rake_idish(account_no) is not null and rake_date(contract_create_date) is not null and rake_num(charge_amount) is not null),
  oc as (select gk, coalesce(nullif(trim(owner), ''), '') as o, count(*) as n from good group by 1, 2),
  grp as (select gk, sum(n)::int as n, count(*) as owners, jsonb_object_agg(o, n) as lines from oc group by gk),
  firsts as (select distinct on (gk) * from good order by gk, _seq)
  insert into bi_active_cases (account_no, contract_create_date, owner, cb, charge_amount, charge_code, contract_status, contract_number, case_number,
    account_name, consultant, product_bundle, merged_bundle, sales_vertical, line_n, owner_lines, batch_id)
  select rake_idish(f.account_no), rake_date(f.contract_create_date), nullif(trim(f.owner), ''), m.cb, rake_num(f.charge_amount), nullif(trim(f.charge_code), ''),
         nullif(trim(f.contract_status), ''), rake_idish(f.contract_number), null, nullif(trim(f.account_name), ''), nullif(trim(f.consultant), ''),
         nullif(trim(f.product_bundle), ''), nullif(trim(f.merged_bundle), ''), nullif(trim(f.sales_vertical), ''), g.n, case when g.owners > 1 then g.lines end, p_batch
    from firsts f join grp g on g.gk = f.gk
    left join rake_owner_map m on m.key = norm_owner(f.owner);
  -- CASED LINES repeated in this file: the natural key kept one row; it carries the count (and the owners, when they differ)
  with dup as (
    select concat_ws(chr(31), coalesce(case_number, ''), coalesce(account_no, ''), coalesce(contract_number, ''), coalesce(charge_code, ''), coalesce(charge_amount, ''), coalesce(contract_create_date, '')) as gk,
           min(case_number) as case_number, min(account_no) as account_no, min(contract_number) as contract_number, min(charge_code) as charge_code,
           min(charge_amount) as charge_amount, min(contract_create_date) as contract_create_date
      from rake_stage_bi where nullif(trim(coalesce(case_number, '')), '') is not null
     group by 1 having count(*) > 1),
  oc as (
    select d.gk, coalesce(nullif(trim(s.owner), ''), '') as o, count(*) as n
      from rake_stage_bi s join dup d
        on concat_ws(chr(31), coalesce(s.case_number, ''), coalesce(s.account_no, ''), coalesce(s.contract_number, ''), coalesce(s.charge_code, ''), coalesce(s.charge_amount, ''), coalesce(s.contract_create_date, '')) = d.gk
     group by 1, 2),
  grp as (select d.*, x.n, x.owners, x.lines from dup d join (select gk, sum(n)::int as n, count(*) as owners, jsonb_object_agg(o, n) as lines from oc group by gk) x on x.gk = d.gk)
  update bi_active_cases b set line_n = g.n, owner_lines = case when g.owners > 1 then g.lines end
    from grp g
   where b.batch_id = p_batch and b.account_no = rake_idish(g.account_no) and b.contract_create_date = rake_date(g.contract_create_date)
     and b.charge_amount = rake_num(g.charge_amount) and b.case_number = rake_idish(g.case_number)
     and coalesce(b.contract_number, '') = coalesce(rake_idish(g.contract_number), '') and coalesce(b.charge_code, '') = coalesce(nullif(trim(g.charge_code), ''), '');
  select min(contract_create_date), max(contract_create_date) into lo, hi from bi_active_cases
   where batch_id = p_batch and upper(trim(coalesce(charge_code, ''))) not in (select k from engine_rule_lists where list = 'exclude_charge_codes')
     and account_no not in (select k from engine_rule_lists where list = 'exclude_accounts');
  perform rake_finish_span(p_file, p_batch, lo, hi, lo, hi, false);
end $$;
create or replace function rake_finish_vici(p_file uuid, p_batch text) returns void language plpgsql as $$
declare lo date; hi date;
begin
  select min(call_day), max(call_day) into lo, hi from vici_file_day where batch_id = p_batch;
  perform rake_finish_span(p_file, p_batch, lo, hi, lo, hi, false);
end $$;
create or replace function rake_finish_sf_closed(p_file uuid, p_batch text) returns void language plpgsql as $$
declare lo date; hi date;
begin
  select min((rake_sf_ts_local(closed_at) at time zone 'Africa/Johannesburg')::date), max((rake_sf_ts_local(closed_at) at time zone 'Africa/Johannesburg')::date) into lo, hi from rake_stage_sf_closed;
  perform rake_finish_span(p_file, p_batch, lo, hi, lo, hi, false);
end $$;
create or replace function rake_finish_sf_open(p_file uuid, p_batch text) returns void language plpgsql as $$
declare d date;
begin
  select rake_date(snapshot_date) into d from rake_stage_sf_open where snapshot_date is not null limit 1;
  perform rake_finish_span(p_file, p_batch, d, d, d, d, false);
end $$;

-- ---- 6. the contracts --------------------------------------------------------------------------------
alter table rake_page_contracts add column if not exists finish_fn text;
insert into rake_page_contracts (source, stage, merge_fn, lake_cols) values
  ('ATTENDANCE',     'rake_stage_att',      'rake_merge_att',      array['attendance_date','employee_code','employee_name','title','employee_type','department','reports_to','status_code','status']),
  ('QA_EVALUATIONS', 'rake_stage_qa',       'rake_merge_qa',       array['record_id','date_of_call','date_of_assessment','submitted_at','status','sales_agent','sales_agent_cb','team_leader','campaign','qa_agent','score_pct','escalation','coaching_category','critical_fail','priority','dispute_count','dispute_status','call_duration','assessment_type','offense_number','qa_close_decision','call_id','coaching_sub','critical_sub','sla_deadline','ghl_opportunity_id','tl1_notes','tl2_notes','sm_reason']),
  ('SF_INACTIVE',    'rake_stage_inactive', 'rake_merge_inactive', array['account_number','contract_status','account_name','contract_number','owner','create_date','deactivate_date','charge_amount','charge_code','product_bundle','consultant','case_number','marketing_type','merged_bundle'])
on conflict (source) do update set stage = excluded.stage, merge_fn = excluded.merge_fn, lake_cols = excluded.lake_cols;
update rake_page_contracts set finish_fn = case source when 'ATTENDANCE' then 'rake_finish_att' when 'QA_EVALUATIONS' then 'rake_finish_qa' when 'SF_INACTIVE' then 'rake_finish_inactive'
  when 'BI_ACTIVE_CASES' then 'rake_finish_bi' when 'VICI_CALL_REPORT' then 'rake_finish_vici' when 'SF_CLOSED_CASES' then 'rake_finish_sf_closed' when 'SF_OPEN_CASES' then 'rake_finish_sf_open' end;

-- ---- 7. begin refuses CallX in words; finish records the span (both otherwise migration-042 verbatim) ----
create or replace function rake_page_begin(p_file uuid, p_source text, p_sha text default null, p_bytes bigint default null)
returns jsonb language plpgsql security definer set search_path = public, pgmq as $$
declare c rake_page_contracts%rowtype; f upload_files%rowtype; d uuid; busy record;
begin
  -- CallX is retired (the whole floor dials on ViciDial since 1 Sep 2026; a Call Records file is refused WHOLE since 15 Sep)
  if upper(coalesce(p_source, '')) like 'CALLX%' then
    update upload_files set status = 'failed', error = 'refused: CallX is retired — the floor dials on ViciDial; drop the ViciDial EXPORT_CALL_REPORT instead' where id = p_file and status <> 'loaded';
    return jsonb_build_object('ok', false, 'refused', true, 'error', 'CallX is retired (the whole floor dials on ViciDial since 1 Sep 2026) — this Call Records file was not loaded. Drop the ViciDial EXPORT_CALL_REPORT on the ViciDial slot.');
  end if;
  select * into c from rake_page_contracts where source = p_source;
  if not found then return jsonb_build_object('ok', false, 'error', 'unknown source ' || coalesce(p_source, '')); end if;
  select * into f from upload_files where id = p_file;
  if not found then return jsonb_build_object('ok', false, 'error', 'unknown upload'); end if;
  if f.status = 'loaded' then return jsonb_build_object('ok', false, 'error', 'already loaded'); end if;
  if p_sha is not null then
    select id into d from upload_files where sha256 = p_sha and id <> p_file and status = 'loaded' limit 1;
    if d is not null then
      update upload_files set status = 'failed', error = 'duplicate of ' || d || ' (same bytes already loaded)', sha256 = null, source = p_source where id = p_file;
      return jsonb_build_object('ok', false, 'error', 'duplicate of ' || d || ' (same bytes already loaded)', 'duplicate', true);
    end if;
  end if;
  select id, file_name into busy from upload_files
   where source = p_source and status in ('loading', 'transforming') and id <> p_file
     and coalesce(validated_at, received_at) > now() - interval '30 minutes' limit 1;
  if busy.id is not null then
    return jsonb_build_object('ok', false, 'error', 'another file is loading into ' || p_source || ' (' || busy.file_name || ') — try again in a few minutes', 'busy', true);
  end if;
  execute format('truncate %I', c.stage);
  update upload_files set status = 'loading', source = p_source, sha256 = coalesce(p_sha, sha256), bytes = coalesce(p_bytes, bytes),
         validated_at = now(), attempts = attempts + 1, error = null, checkpoint = null, rows_loaded = 0, rows_rejected = 0
   where id = p_file;
  perform pgmq.delete('ingest', q.msg_id) from pgmq.q_ingest q where q.message ->> 'file_id' = p_file::text;
  return jsonb_build_object('ok', true, 'stage', c.stage, 'cols', to_jsonb(c.lake_cols));
end $$;

create or replace function rake_page_finish(p_file uuid, p_rows_in bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c rake_page_contracts%rowtype; f upload_files%rowtype; b text; u upload_files%rowtype;
begin
  select * into f from upload_files where id = p_file;
  if not found or f.status <> 'loading' then return jsonb_build_object('ok', false, 'error', 'file is not loading'); end if;
  select * into c from rake_page_contracts where source = f.source;
  b := 'rake:' || p_file;
  update batches set loaded_rows = f.rows_loaded, rejected_rows = f.rows_rejected, raw_rows = p_rows_in, status = 'loaded' where batch_id = b;
  if c.finish_fn is not null then execute format('select %I($1, $2)', c.finish_fn) using p_file, b; end if;   -- staging still holds the whole file here
  execute format('truncate %I', c.stage);
  update upload_files set status = 'loaded', loaded_at = now(), rows_in = p_rows_in, checkpoint = null where id = p_file;
  select * into u from upload_files where id = p_file;
  return jsonb_build_object('ok', true, 'rows_loaded', f.rows_loaded, 'rows_rejected', f.rows_rejected, 'span_from', u.span_from, 'span_to', u.span_to);
end $$;

-- ---- 8. locked down: the Worker's service role only ---------------------------------------------------
revoke all on engine_rule_lists, vici_file_day, rake_stage_att, rake_stage_qa, rake_stage_inactive from public, anon, authenticated;
grant all on vici_file_day, rake_stage_att, rake_stage_qa, rake_stage_inactive to service_role;
grant select on engine_rule_lists to service_role;
grant select, insert, update, delete on attendance, qa_evaluations, sf_inactive to service_role;
revoke execute on function engine_batch_done(text), engine_eff_batch(text, text), rake_apply_att(text), rake_apply_qa(text), rake_apply_inactive(text),
  rake_merge_sf_closed(text, bigint, bigint), engine_qa_code(text), engine_norm_name(text), engine_vici_system(text), engine_is_opt_in(text), engine_is_sale_disp(text),
  rake_merge_att(text, bigint, bigint), rake_merge_qa(text, bigint, bigint), rake_merge_inactive(text, bigint, bigint), rake_merge_bi(text, bigint, bigint),
  rake_merge_vici(text, bigint, bigint), rake_finish_span(uuid, text, date, date, date, date, boolean), rake_finish_att(uuid, text), rake_finish_qa(uuid, text),
  rake_finish_inactive(uuid, text), rake_finish_bi(uuid, text), rake_finish_vici(uuid, text), rake_finish_sf_closed(uuid, text), rake_finish_sf_open(uuid, text),
  rake_page_begin(uuid, text, text, bigint), rake_page_finish(uuid, bigint) from public, anon, authenticated;
grant execute on function engine_batch_done(text), engine_eff_batch(text, text), rake_apply_att(text), rake_apply_qa(text), rake_apply_inactive(text),
  rake_merge_sf_closed(text, bigint, bigint), engine_qa_code(text), engine_norm_name(text), engine_vici_system(text), engine_is_opt_in(text), engine_is_sale_disp(text),
  rake_merge_att(text, bigint, bigint), rake_merge_qa(text, bigint, bigint), rake_merge_inactive(text, bigint, bigint), rake_merge_bi(text, bigint, bigint),
  rake_merge_vici(text, bigint, bigint), rake_finish_span(uuid, text, date, date, date, date, boolean), rake_finish_att(uuid, text), rake_finish_qa(uuid, text),
  rake_finish_inactive(uuid, text), rake_finish_bi(uuid, text), rake_finish_vici(uuid, text), rake_finish_sf_closed(uuid, text), rake_finish_sf_open(uuid, text),
  rake_page_begin(uuid, text, text, bigint), rake_page_finish(uuid, bigint) to service_role;

-- ==== ROLLBACK (by hand, AFTER migration-057's rollback; uncomment and run) ====
-- -- The added columns stay (nullable; line_n defaults to 1, which the 030 merge never touches) so nothing loaded is lost.
-- delete from rake_page_contracts where source in ('ATTENDANCE', 'QA_EVALUATIONS', 'SF_INACTIVE');
-- alter table rake_page_contracts drop column if exists finish_fn;
-- drop function if exists rake_merge_att(text, bigint, bigint), rake_merge_qa(text, bigint, bigint), rake_merge_inactive(text, bigint, bigint);
-- drop function if exists rake_finish_att(uuid, text), rake_finish_qa(uuid, text), rake_finish_inactive(uuid, text), rake_finish_bi(uuid, text), rake_finish_vici(uuid, text), rake_finish_sf_closed(uuid, text), rake_finish_sf_open(uuid, text);
-- drop function if exists rake_finish_span(uuid, text, date, date, date, date, boolean);
-- drop function if exists rake_apply_att(text), rake_apply_qa(text), rake_apply_inactive(text);
-- -- (bi_active_cases / sf_closed_cases.prev_batch_id stay: nullable, unread once the views are gone)
-- drop table if exists rake_stage_att, rake_stage_qa, rake_stage_inactive, vici_file_day;
-- -- rake_page_begin and rake_page_finish as migration-042 wrote them:
-- create or replace function rake_page_begin(p_file uuid, p_source text, p_sha text default null, p_bytes bigint default null)
-- returns jsonb language plpgsql security definer set search_path = public, pgmq as $$
-- declare c rake_page_contracts%rowtype; f upload_files%rowtype; d uuid; busy record;
-- begin
--   select * into c from rake_page_contracts where source = p_source;
--   if not found then return jsonb_build_object('ok', false, 'error', 'unknown source ' || coalesce(p_source, '')); end if;
--   select * into f from upload_files where id = p_file;
--   if not found then return jsonb_build_object('ok', false, 'error', 'unknown upload'); end if;
--   if f.status = 'loaded' then return jsonb_build_object('ok', false, 'error', 'already loaded'); end if;
--   if p_sha is not null then
--     select id into d from upload_files where sha256 = p_sha and id <> p_file and status = 'loaded' limit 1;
--     if d is not null then
--       update upload_files set status = 'failed', error = 'duplicate of ' || d || ' (same bytes already loaded)', sha256 = null where id = p_file;
--       return jsonb_build_object('ok', false, 'error', 'duplicate of ' || d || ' (same bytes already loaded)', 'duplicate', true);
--     end if;
--   end if;
--   select id, file_name into busy from upload_files
--    where source = p_source and status in ('loading', 'transforming') and id <> p_file
--      and coalesce(validated_at, received_at) > now() - interval '30 minutes' limit 1;
--   if busy.id is not null then
--     return jsonb_build_object('ok', false, 'error', 'another file is loading into ' || p_source || ' (' || busy.file_name || ') — try again in a few minutes', 'busy', true);
--   end if;
--   execute format('truncate %I', c.stage);
--   update upload_files set status = 'loading', source = p_source, sha256 = coalesce(p_sha, sha256), bytes = coalesce(p_bytes, bytes),
--          validated_at = now(), attempts = attempts + 1, error = null, checkpoint = null, rows_loaded = 0, rows_rejected = 0
--    where id = p_file;
--   perform pgmq.delete('ingest', q.msg_id) from pgmq.q_ingest q where q.message ->> 'file_id' = p_file::text;
--   return jsonb_build_object('ok', true, 'stage', c.stage, 'cols', to_jsonb(c.lake_cols));
-- end $$;
-- create or replace function rake_page_finish(p_file uuid, p_rows_in bigint)
-- returns jsonb language plpgsql security definer set search_path = public as $$
-- declare c rake_page_contracts%rowtype; f upload_files%rowtype; b text;
-- begin
--   select * into f from upload_files where id = p_file;
--   if not found or f.status <> 'loading' then return jsonb_build_object('ok', false, 'error', 'file is not loading'); end if;
--   select * into c from rake_page_contracts where source = f.source;
--   b := 'rake:' || p_file;
--   update batches set loaded_rows = f.rows_loaded, rejected_rows = f.rows_rejected, raw_rows = p_rows_in, status = 'loaded' where batch_id = b;
--   execute format('truncate %I', c.stage);
--   update upload_files set status = 'loaded', loaded_at = now(), rows_in = p_rows_in, checkpoint = null where id = p_file;
--   return jsonb_build_object('ok', true, 'rows_loaded', f.rows_loaded, 'rows_rejected', f.rows_rejected);
-- end $$;
-- -- rake_merge_bi as migration-030 wrote it, rake_merge_vici as migration-028 wrote it:
-- create or replace function rake_merge_bi(p_batch text, p_from bigint, p_to bigint) returns table (merged bigint, rejected bigint)
-- language plpgsql as $$
-- declare n bigint; r bigint;
-- begin
--   with src as (
--     select rake_idish(account_no) as account_no, rake_date(contract_create_date) as contract_create_date, nullif(trim(owner), '') as owner,
--            rake_num(charge_amount) as charge_amount, nullif(trim(charge_code), '') as charge_code, nullif(trim(contract_status), '') as contract_status,
--            rake_idish(contract_number) as contract_number, rake_idish(case_number) as case_number, nullif(trim(account_name), '') as account_name,
--            nullif(trim(consultant), '') as consultant, nullif(trim(product_bundle), '') as product_bundle, nullif(trim(merged_bundle), '') as merged_bundle,
--            nullif(trim(sales_vertical), '') as sales_vertical
--       from rake_stage_bi where _seq > p_from and _seq <= p_to),
--   good as (select s.*, m.cb from src s left join rake_owner_map m on m.key = norm_owner(s.owner) where s.account_no is not null and s.contract_create_date is not null and s.charge_amount is not null),
--   ins as (
--     insert into bi_active_cases (account_no, contract_create_date, owner, cb, charge_amount, charge_code, contract_status, contract_number, case_number, account_name, consultant, product_bundle, merged_bundle, sales_vertical, batch_id)
--     select distinct on (case_number, account_no, coalesce(contract_number, ''), coalesce(charge_code, ''), charge_amount, contract_create_date)
--            account_no, contract_create_date, owner, cb, charge_amount, charge_code, contract_status, contract_number, case_number, account_name, consultant, product_bundle, merged_bundle, sales_vertical, p_batch
--       from good order by case_number, account_no, coalesce(contract_number, ''), coalesce(charge_code, ''), charge_amount, contract_create_date
--     on conflict (case_number, account_no, coalesce(contract_number, ''), coalesce(charge_code, ''), charge_amount, contract_create_date) do update set
--       owner = excluded.owner, cb = coalesce(excluded.cb, bi_active_cases.cb), contract_status = excluded.contract_status, account_name = excluded.account_name, consultant = excluded.consultant,
--       product_bundle = excluded.product_bundle, merged_bundle = excluded.merged_bundle, sales_vertical = excluded.sales_vertical, batch_id = excluded.batch_id
--     returning 1)
--   select (select count(*) from ins), (select count(*) from src) - (select count(*) from good) into n, r;
--   return query select n, r;
-- end $$;
-- create or replace function rake_merge_vici(p_batch text, p_from bigint, p_to bigint) returns table (merged bigint, rejected bigint)
-- language plpgsql as $$
-- declare n bigint; r bigint;
-- begin
--   with src as (
--     select rake_sf_ts_local(call_date) as call_date, coalesce(nullif(trim(agent_login), ''), '') as agent_login, coalesce(nullif(trim(lead_id), ''), '') as lead_id,
--            coalesce(nullif(trim(status), ''), '') as status, nullif(trim(full_name), '') as full_name, nullif(trim(user_group), '') as user_group,
--            nullif(trim(campaign_id), '') as campaign_id, coalesce(rake_num(length_in_sec), 0)::int as length_in_sec, nullif(trim(status_name), '') as status_name
--       from rake_stage_vici where _seq > p_from and _seq <= p_to),
--   good as (select * from src where call_date is not null),
--   ins as (
--     insert into vici_calls (call_date, call_day, agent_login, lead_id, status, full_name, user_group, campaign_id, length_in_sec, status_name, employee_code, batch_id)
--     select distinct on (call_date, agent_login, lead_id, status) call_date, (call_date at time zone 'Africa/Johannesburg')::date, agent_login, lead_id, status, full_name, user_group, campaign_id, length_in_sec, status_name,
--            case when upper(regexp_replace(agent_login, '[^A-Za-z0-9]', '', 'g')) ~ '^CB\d+$' then upper(regexp_replace(agent_login, '[^A-Za-z0-9]', '', 'g')) else null end, p_batch
--       from good order by call_date, agent_login, lead_id, status
--     on conflict (call_date, agent_login, lead_id, status) do update set call_day = excluded.call_day, full_name = excluded.full_name, user_group = excluded.user_group,
--       campaign_id = excluded.campaign_id, length_in_sec = excluded.length_in_sec, status_name = excluded.status_name, employee_code = excluded.employee_code, batch_id = excluded.batch_id
--     returning 1)
--   select (select count(*) from ins), (select count(*) from src) - (select count(*) from good) into n, r;
--   return query select n, r;
-- end $$;
-- -- rake_merge_sf_closed as migration-029 wrote it:
-- create or replace function rake_merge_sf_closed(p_batch text, p_from bigint, p_to bigint) returns table (merged bigint, rejected bigint)
-- language plpgsql as $$
-- declare n bigint; r bigint;
-- begin
--   with src as (
--     select rake_idish(case_number) as case_number, rake_sf_ts_local(closed_at) as closed_ts, nullif(trim(case_id), '') as case_id,
--            rake_sf_ts_local(opened_at) as opened_at, nullif(trim(disposition), '') as disposition, nullif(trim(status), '') as status,
--            rake_num(age_hours) as age_hours, rake_idish(account_number) as account_number, nullif(trim(account_name), '') as account_name,
--            nullif(trim(case_owner), '') as case_owner
--       from rake_stage_sf_closed where _seq > p_from and _seq <= p_to),
--   good as (
--     select *, (closed_ts at time zone 'Africa/Johannesburg')::date as closed_day,
--            ((closed_ts at time zone 'Africa/Johannesburg')::date::timestamp at time zone 'UTC') as closed_at
--       from src where closed_ts is not null and case_number is not null),
--   ins as (
--     insert into sf_closed_cases (case_number, closed_at, closed_ts, closed_day, case_id, opened_at, disposition, status, age_hours, account_number, account_name, case_owner, employee_code, batch_id)
--     select distinct on (case_number, closed_at) case_number, closed_at, closed_ts, closed_day, case_id, opened_at, disposition, status, age_hours,
--            account_number, account_name, case_owner, rake_owner_cb(case_owner), p_batch
--       from good order by case_number, closed_at, closed_ts desc
--     on conflict (case_number, closed_at) do update set closed_ts = excluded.closed_ts, closed_day = excluded.closed_day, case_id = excluded.case_id,
--       opened_at = excluded.opened_at, disposition = excluded.disposition, status = excluded.status, age_hours = excluded.age_hours,
--       account_number = excluded.account_number, account_name = excluded.account_name, case_owner = excluded.case_owner,
--       employee_code = coalesce(excluded.employee_code, sf_closed_cases.employee_code), batch_id = excluded.batch_id, loaded_at = now()
--     returning 1)
--   select (select count(*) from ins), (select count(*) from src) - (select count(*) from good) into n, r;
--   return query select n, r;
-- end $$;
-- drop function if exists engine_qa_code(text), engine_norm_name(text), engine_vici_system(text), engine_is_opt_in(text), engine_is_sale_disp(text);
-- drop function if exists engine_eff_batch(text, text), engine_batch_done(text);
-- drop table if exists engine_rule_lists;
-- grant execute on function rake_page_begin(uuid, text, text, bigint), rake_page_finish(uuid, bigint), rake_merge_bi(text, bigint, bigint), rake_merge_vici(text, bigint, bigint) to service_role;
