-- Taventra Hub · Everything the app deletes by itself is on this list, and on docs/WHAT_IS_DELETED.md (data safety plan, stage 1).
-- It follows every scheduled job through the functions it calls and compares the tables they delete from with the list below.
-- It also keeps a fingerprint of every function that deletes or blanks: change a time or a condition and it fails until somebody has read the rules again.
-- It fails when a new clean-up is added, or an old one starts deleting from one more table: decide how long the records are kept, who chooses it,
-- write it in docs/WHAT_IS_DELETED.md and the guide "How long records are kept", and add it here. Demos have jobs of their own and are left out.
-- It can't see: rows that go because a row above them goes, triggers, and the server functions that remove files (clock-photo, storage). The document says them.
-- Self-rolling-back. LOCAL HARNESS AND CI ONLY: it changes a scheduled function for a moment.
do $t$
declare
  listed constant text[] := array[
    -- a business's own records, at a time that the business chose
    'hr-retention: private.hr_holds', 'keep accidents: private.hr_accidents', 'keep applicants: private.hr_applicants', 'keep cases: private.hr_cases', 'keep changes: private.hr_changes',
    'keep contracts: private.hr_benefit_members', 'keep contracts: private.hr_development', 'keep contracts: private.hr_development_steps', 'keep contracts: private.hr_feedback', 'keep contracts: private.hr_goals',
    'keep contracts: private.hr_letters', 'keep contracts: private.hr_meetings', 'keep contracts: private.hr_successors', 'keep contracts: private.staff_documents',
    'keep pay_runs: private.pay_requests', 'keep pay_runs: private.pay_run_items', 'keep pay_runs: private.pay_runs', 'keep questions: private.hr_questions',
    'keep right_to_work: private.hr_starter_papers', 'keep right_to_work: private.staff_documents',
    'keep tips: private.pay_run_items', 'keep tips: private.tip_periods', 'keep tips: private.tip_policies', 'keep tips: private.tip_requests',
    'staff-documents-sweep: private.staff_documents', 'ev-enquiries-purge: public.ev_enquiries', 'spa-consult-purge: public.spa_blocks', 'fnb-retention: public.fnb_refusal_notes',
    'ns-purge: public.ns_checkins', 'ns-purge: public.ns_plans',
    -- a business's own records, at a time that is the same for everybody
    'purge-deleted-people: auth.users', 'purge-deleted-people: public.deleted_members', 'purge-deleted-people: public.memberships', 'purge-deleted-people: public.invitations', 'purge-deleted-people: public.notifications',
    -- private.forget_person: what went with their account before (their own messages, comments, settings), in the tables that the catalogue gives it
    'purge-deleted-people: %s',
    'ev-documents-purge: public.ev_document_drafts', 'ev-documents-purge: public.ev_documents', 'ev-documents-purge: public.ev_invoice_drafts',
    'hk-lost-owner-purge: private.hk_lost_owners',
    'hr-listening-night: private.hr_activities', 'hr-listening-night: private.hr_activity_coming', 'hr-listening-night: private.hr_thanks',
    'hr-survey-night: private.hr_survey_answers', 'hr-survey-night: private.hr_survey_done', 'spa-consult-purge: public.spa_waitlist',
    'integrations-purge: private.hr_partner_batches', 'integrations-purge: private.hr_partner_inbox', 'integrations-purge: private.hr_partner_outbox', 'purge-ai-requests: public.ai_requests',
    -- the app's own notes and figures that it works out again
    'action-escalations: private.action_alerts', 'action-escalations: public.action_item_states', 'business-events-partitions: private.business_events_default', 'close-stale-ai-runs: private.ai_run_keys',
    'fin-cash-check: private.fin_month_rows', 'fin-link-tidy: private.fin_link_starts', 'hr-case-morning: private.hr_case_tries', 'integrations-purge: public.integration_sync_runs', 'integrations-purge: public.integration_webhook_events',
    'metrics-jobs: public.metrics_daily', 'metrics-nightly: public.metrics_daily', 'pms-purge: private.pms_sync_jobs', 'pms-purge: private.pms_sync_log', 'pms-sync: private.pms_sync_alerts',
    'purge-ai-core: public.ai_runs', 'purge-app-faults: private.app_faults', 'purge-jobs: private.jobs', 'reg-monitor-purge: private.reg_monitor_jobs', 'reg-monitor-purge: public.reg_monitor_runs',
    'shift-notices: private.shift_notices_sent', 'spa-consult-purge: private.spa_public_slots', 'staff-documents-sweep: private.storage_purge_queue',
    'weather-sync: private.weather_jobs', 'weather-sync: public.weather_forecasts',
    -- fingerprints: read what the function deletes and when, compare it with docs/WHAT_IS_DELETED.md and the Help guide, then put the new one here
    'private.action_escalation_sweep 4176f75c', 'private.ai_close_stale_runs 4677a34d', 'private.blank_person_audit 44227b59', 'private.business_events_ensure_partitions 881a3abd', 'private.clock_photos_purge 7d9de04f',
    'private.ev_documents_purge 4b3a005d', 'private.ev_enquiries_purge ad4ee068', 'private.fin_link_tidy cddcb9a5', 'private.fnb_retention_sweep d942dfce', 'private.hk_lost_owner_purge 56659059',
    'private.hr_applicant_until be76cdd5', 'private.hr_case_morning 551532c6', 'private.hr_drop_applicants 364d005c', 'private.hr_growing_delete a3c0b00d', 'private.hr_held 8586ca1c',
    'private.hr_keep_months e5b10ceb', 'private.hr_keep_until 27038f6a', 'private.hr_listening_night c4fa0809', 'private.hr_purge 21cee62e', 'private.hr_purge_accidents 40462c4b',
    'private.hr_purge_applicants d61fbd37', 'private.hr_purge_benefits 4ab3e872', 'private.hr_purge_cases 17cb0577', 'private.hr_purge_changes ab65d204',
    'private.hr_purge_contracts a47596b2', 'private.hr_purge_documents 38ce2634', 'private.hr_purge_growing 7ad2b3f2', 'private.hr_purge_papers_and_growing a84b8a56',
    'private.hr_purge_pay_runs ef63be3b', 'private.hr_purge_questions c56d7e75', 'private.hr_purge_right_to_work a0dc7584', 'private.hr_purge_surveys 446bb1aa',
    'private.hr_purge_tips ccdb00c6', 'private.hr_survey_finish b8392c7e', 'private.hr_survey_night ccd4783f', 'private.integration_purge 5e1882bd', 'private.ns_over 9ab977e2', 'private.ns_purge c6e30c7d',
    'private.forget_person c509fc18', 'private.keep_nameless a9a4851d', 'private.pms_fill_practice 8636094c', 'private.pms_purge 626b419e', 'private.purge_ai_core 29fa0258', 'private.purge_ai_requests 584af07a', 'private.purge_app_faults f20461fa',
    'private.purge_deleted_members 9903186e', 'private.purge_jobs 51e02de7', 'private.reg_monitor_purge 4d4d2866', 'private.shift_notice_sweep 1ce2d2b5',
    'private.spa_blank_booking_guest 17c3f855', 'private.spa_consult_purge 5fa837df', 'private.spa_guest_purge 23fabd9a', 'private.staff_documents_sweep 235fbfa0',
    'private.storage_purge 5c7c6a34', 'private.weather_queue d396467d'];
  found text[]; fails text[] := '{}'; x text;
begin
  execute $f$ create function pg_temp.clean_ups() returns text[] language sql set search_path = '' as $b$
  with recursive fns as materialized (
    select p.oid, (n.nspname || '.' || p.proname) collate "default" as name, lower(regexp_replace(regexp_replace(coalesce(pg_get_function_sqlbody(p.oid), p.prosrc), '--[^\n]*', '', 'g'), '\s+', ' ', 'g')) as src
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') and p.prokind in ('f', 'p')
  ), calls as materialized (
    select f.name as caller, m[1] collate "default" as called from fns f cross join lateral regexp_matches(f.src, '((?:public|private)\.[a-z_0-9]+) ?\(', 'g') m
  ), walk as (
    select j.jobname::text collate "default" as root, m[1] collate "default" as name from cron.job j cross join lateral regexp_matches(lower(j.command), '((?:public|private)\.[a-z_0-9]+) ?\(', 'g') m where j.jobname not in ('demo-work', 'demo-run-out', 'demo-cleanup')
    union select ('keep ' || k.kind) collate "default", ('private.' || k.purge_fn) collate "default" from private.hr_retention_kinds k where k.purge_fn is not null
    union select w.root, c.called from walk w join calls c on c.caller = w.name
  ), texts as (
    select w.root, f.src from walk w join fns f using (name) union all select j.jobname::text, j.command from cron.job j where j.jobname not in ('demo-work', 'demo-run-out', 'demo-cleanup')
  )
  -- a name that is put together while it runs comes out as %, and a table without its schema as the bare word: both fail.
  -- The second kind of line is a fingerprint of every function that deletes or blanks something: a changed time or condition changes it.
  select (select coalesce(array_agg(distinct t.root || ': ' || m[1]), '{}')
          from texts t cross join lateral regexp_matches(t.src, '(?:delete from|truncate(?: table)?|drop table(?: if exists)?|merge into) (?:only )?"?([a-z_0-9.%]+)', 'g') m)
      || (select coalesce(array_agg(distinct f.name || ' ' || left(md5(f.src), 8)), '{}')
          from walk w join fns f using (name) where (f.src ~ '(delete from|truncate|drop table|merge into)' or f.name ~ '(purge|blank|retention|hr_keep|hr_held|hr_applicant_until|keep_nameless|ns_over)') and f.name not in ('private.fin_work_out_month', 'private.metrics_refresh'))
  $b$ $f$;
  found := pg_temp.clean_ups();

  foreach x in array (select coalesce(array_agg(a order by a), '{}') from unnest(found) a where a <> all (listed)) loop fails := fails || ('not on the list: ' || x); end loop;
  foreach x in array (select coalesce(array_agg(a order by a), '{}') from unnest(listed) a where a <> all (found)) loop fails := fails || ('on the list, but nothing deletes it any more: ' || x); end loop;
  if array_length(fails, 1) > 0 then raise exception E'CLEAN-UPS LISTED TESTS FAILED\n%', array_to_string(fails, E'\n'); end if;

  -- the check itself works: a clean-up that nobody wrote down is found, two functions away from its job
  execute 'create function private.zz_new_clean_up() returns void language sql set search_path = '''' as ''delete from public.tasks where false''';
  execute 'create or replace function private.purge_jobs() returns integer language plpgsql security definer set search_path = '''' as ''begin perform private.zz_new_clean_up(); return 0; end''';
  if not 'purge-jobs: public.tasks' = any (pg_temp.clean_ups()) then raise exception 'CLEAN-UPS LISTED TESTS FAILED: a new clean-up was not found'; end if;
  -- and so is a time that somebody made shorter
  execute replace(pg_get_functiondef('private.ev_enquiries_purge()'::regprocedure), '30 days', '1 day');
  if not exists (select 1 from unnest(pg_temp.clean_ups()) a where a like 'private.ev_enquiries_purge %' and a <> all (listed)) then raise exception 'CLEAN-UPS LISTED TESTS FAILED: a shorter time was not found'; end if;
  raise exception 'CLEAN-UPS LISTED TESTS PASSED (3/3)';
end $t$;
