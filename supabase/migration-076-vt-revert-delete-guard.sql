-- migration-076 — vt_upload_revert deletes only cases the reverted upload CREATED (review of 075, 30 Nov 2026)
--
-- 075 inferred "created by p_id" from "no events from another upload". Events record status changes, so a case another
-- upload created without leaving an event, and p_id merely touched, could be listed for deletion if a replay ever missed
-- it. A case p_id created was first seen on p_id's extract day or later — so a delete candidate first seen BEFORE it is
-- refused (revert_delete_predates). The applied revert of upload #6 (30 Nov) met this rule: all 159 deleted cases were
-- first seen 2026-11-28, its extract day. Everything else in the function is 075's, unchanged.
--
-- Apply: node tools/apply-migration.mjs supabase/migration-076-vt-revert-delete-guard.sql (after 075)
-- Guarded by nicks_code/diagnostics/verify-vt-revert.mjs.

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
  select d.cn::text into v_bad from unnest(p_delete) d(cn) join vt_cases c on c.case_number = d.cn where c.first_seen < u.extract_on limit 1;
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
