-- UNDO migration-078: puts back exactly the anon / authenticated grants production had on 2026-12-28 (read from its catalog).
-- This RE-OPENS the 22 views to the public roles. Use it only if something is proven to need them, and prefer granting
-- that one object instead.
--   node tools/apply-migration.mjs specs/090-private-by-default/rollback.sql
set local lock_timeout = '5s';

do $$
declare n text;
begin
  foreach n in array array[
    'accounts_on_default_password', 'active_agents', 'active_campaigns', 'agent_day', 'agent_list',
    'agent_list_asof', 'agent_list_current', 'agent_list_import', 'agent_list_integrity', 'agent_list_raw',
    'agent_sync_integrity', 'agent_sync_logs', 'app_sessions', 'app_users', 'ask_log', 'attendance', 'auth_log',
    'batches', 'bi_active_cases', 'bi_active_cases_default', 'bi_active_cases_p20260601',
    'bi_active_cases_p20260701', 'bi_active_cases_p20260801', 'bi_active_cases_p20260901',
    'bi_active_cases_p20261001', 'bi_active_cases_p20261101', 'bi_active_cases_p20261201',
    'bi_active_cases_p20270101', 'bi_active_cases_p20270201', 'bi_money_by_agent', 'bi_money_by_month',
    'bi_money_total', 'callx_calls', 'campaign_sync_logs', 'campaigns', 'daily_eod', 'data_reach', 'dedupe_log',
    'kv_write_log', 'lake_audit', 'lake_duplicates', 'lake_unmatched', 'lm_open_book_cache', 'pipeline_runs',
    'qa_evaluations', 'rake_owner_map', 'rake_page_contracts', 'rake_rejects_bi', 'rake_rejects_sf_closed',
    'rake_rejects_sf_open', 'rake_rejects_vici', 'rake_stage_bi', 'rake_stage_sf_closed', 'rake_stage_sf_open',
    'rake_stage_vici', 'referrals', 'rules', 'save_failures', 'sf_closed_cases', 'sf_closed_cases_default',
    'sf_closed_cases_p20260701', 'sf_closed_cases_p20260801', 'sf_closed_cases_p20260901',
    'sf_closed_cases_p20261001', 'sf_closed_cases_p20261101', 'sf_closed_cases_p20261201',
    'sf_closed_cases_p20270101', 'sf_closed_cases_p20270201', 'sf_inactive', 'sf_open_cases',
    'sf_open_cases_default', 'sf_open_cases_p20251001', 'sf_open_cases_p20251101', 'sf_open_cases_p20251201',
    'sf_open_cases_p20260101', 'sf_open_cases_p20260201', 'sf_open_cases_p20260301', 'sf_open_cases_p20260401',
    'sf_open_cases_p20260501', 'sf_open_cases_p20260601', 'sf_open_cases_p20260701', 'sf_open_cases_p20260801',
    'sf_open_cases_p20260901', 'sf_open_cases_p20261001', 'sf_open_cases_p20261101', 'sf_open_cases_p20261201',
    'sf_open_cases_p20270101', 'sf_open_cases_p20270201', 'sf_open_queue_daily', 'source_cadence', 'store_freshness',
    'team_leader_cbs', 'upload_coverage', 'upload_files', 'upload_manifest_files', 'vici_calls',
    'vici_calls_default', 'vici_calls_p20260801', 'vici_calls_p20260901', 'vici_calls_p20261001',
    'vici_calls_p20261101', 'vici_calls_p20261201', 'vici_calls_p20270101', 'vici_calls_p20270201'
  ] loop
    if to_regclass('public.' || quote_ident(n)) is not null then execute format('grant all on table public.%I to anon, authenticated', n); end if;
  end loop;
  foreach n in array array[
    'agent_list_import_id_seq', 'agent_list_raw_id_seq', 'agent_sync_logs_id_seq', 'ask_log_id_seq',
    'auth_log_id_seq', 'bi_active_cases_id_seq1', 'campaign_sync_logs_id_seq', 'kv_write_log_id_seq',
    'save_failures_id_seq', 'vt_cycle_targets_log_id_seq'
  ] loop
    if to_regclass('public.' || quote_ident(n)) is not null then execute format('grant all on sequence public.%I to anon, authenticated', n); end if;
  end loop;
end $$;

alter default privileges for role postgres in schema public grant all on tables to anon, authenticated;
alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated;
alter default privileges for role postgres grant execute on functions to public;
alter default privileges for role postgres in schema extensions revoke execute on functions from service_role;
