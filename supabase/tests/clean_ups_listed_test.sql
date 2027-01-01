-- Taventra Hub · Everything the app deletes by itself is on this list, and on docs/WHAT_IS_DELETED.md (data safety plan, stage 1).
-- It follows every scheduled job through the functions it calls and compares the tables they delete from with the list below.
-- It fails when a new clean-up is added, or an old one starts deleting from one more table: decide how long the records are kept, who chooses it,
-- write it in docs/WHAT_IS_DELETED.md and the guide "How long records are kept", and add it here. Demos have jobs of their own and are left out.
-- It can't see rows that go because a row above them goes (people's records after 10 years), nor fields that are blanked; the document says both.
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
    'staff-documents-sweep: private.staff_documents', 'ev-enquiries-purge: public.ev_enquiries', 'spa-consult-purge: public.spa_blocks',
    -- a business's own records, at a time that is the same for everybody
    'purge-deleted-people: auth.users', 'purge-deleted-people: public.deleted_members', 'purge-deleted-people: public.memberships',
    'ev-documents-purge: public.ev_document_drafts', 'ev-documents-purge: public.ev_documents', 'ev-documents-purge: public.ev_invoice_drafts',
    'fnb-retention: public.fnb_eighty_six', 'fnb-retention: public.fnb_refusals', 'hk-lost-owner-purge: private.hk_lost_owners',
    'ns-purge: public.ns_checkins', 'ns-purge: public.ns_plans', 'hr-listening-night: private.hr_activities', 'hr-listening-night: private.hr_activity_coming', 'hr-listening-night: private.hr_thanks',
    'hr-survey-night: private.hr_survey_answers', 'hr-survey-night: private.hr_survey_done', 'spa-consult-purge: public.spa_waitlist',
    'integrations-purge: private.hr_partner_batches', 'integrations-purge: private.hr_partner_inbox', 'integrations-purge: private.hr_partner_outbox', 'purge-ai-requests: public.ai_requests',
    -- the app's own notes and figures that it works out again
    'action-escalations: private.action_alerts', 'action-escalations: public.action_item_states', 'business-events-partitions: private.business_events_default', 'close-stale-ai-runs: private.ai_run_keys',
    'fin-cash-check: private.fin_month_rows', 'hr-case-morning: private.hr_case_tries', 'integrations-purge: public.integration_sync_runs', 'integrations-purge: public.integration_webhook_events',
    'metrics-jobs: public.metrics_daily', 'metrics-nightly: public.metrics_daily', 'pms-purge: private.pms_sync_jobs', 'pms-purge: private.pms_sync_log', 'pms-sync: private.pms_sync_alerts',
    'purge-ai-core: public.ai_runs', 'purge-app-faults: private.app_faults', 'purge-jobs: private.jobs', 'reg-monitor-purge: private.reg_monitor_jobs', 'reg-monitor-purge: public.reg_monitor_runs',
    'shift-notices: private.shift_notices_sent', 'spa-consult-purge: private.spa_public_slots', 'staff-documents-sweep: private.storage_purge_queue',
    'weather-sync: private.weather_jobs', 'weather-sync: public.weather_forecasts'];
  found text[]; fails text[] := '{}'; x text;
begin
  execute $f$ create function pg_temp.clean_ups() returns text[] language sql set search_path = '' as $b$
  with recursive fns as materialized (
    select p.oid, (n.nspname || '.' || p.proname) collate "default" as name, regexp_replace(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '\s+', ' ', 'g') as src
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') and p.prokind in ('f', 'p')
  ), calls as materialized (
    select f.name as caller, m[1] collate "default" as called from fns f cross join lateral regexp_matches(f.src, '((?:public|private)\.[a-z_0-9]+) ?\(', 'g') m
  ), walk as (
    select j.jobname::text collate "default" as root, m[1] collate "default" as name from cron.job j cross join lateral regexp_matches(j.command, '((?:public|private)\.[a-z_0-9]+) ?\(', 'g') m where j.jobname !~ '^demo-'
    union select ('keep ' || k.kind) collate "default", ('private.' || k.purge_fn) collate "default" from private.hr_retention_kinds k where k.purge_fn is not null
    union select w.root, c.called from walk w join calls c on c.caller = w.name
  ), texts as (
    select w.root, f.src from walk w join fns f using (name) union all select j.jobname::text, j.command from cron.job j where j.jobname !~ '^demo-'
  )
  -- a name that is put together while it runs comes out as %, and a table without its schema as the bare word: both fail
  select coalesce(array_agg(distinct t.root || ': ' || lower(m[1])), '{}')
  from texts t cross join lateral regexp_matches(t.src, '(?:delete\s+from|truncate(?:\s+table)?)\s+(?:only\s+)?"?([a-z_0-9.%]+)', 'gi') m;
  $b$ $f$;
  found := pg_temp.clean_ups();

  foreach x in array (select coalesce(array_agg(a order by a), '{}') from unnest(found) a where a <> all (listed)) loop fails := fails || ('not on the list: ' || x); end loop;
  foreach x in array (select coalesce(array_agg(a order by a), '{}') from unnest(listed) a where a <> all (found)) loop fails := fails || ('on the list, but nothing deletes it any more: ' || x); end loop;
  if array_length(fails, 1) > 0 then raise exception E'CLEAN-UPS LISTED TESTS FAILED\n%', array_to_string(fails, E'\n'); end if;

  -- the check itself works: a clean-up that nobody wrote down is found, two functions away from its job
  execute 'create function private.zz_new_clean_up() returns void language sql set search_path = '''' as ''delete from public.tasks where false''';
  execute 'create or replace function private.purge_jobs() returns integer language plpgsql security definer set search_path = '''' as ''begin perform private.zz_new_clean_up(); return 0; end''';
  if not 'purge-jobs: public.tasks' = any (pg_temp.clean_ups()) then raise exception 'CLEAN-UPS LISTED TESTS FAILED: a new clean-up was not found'; end if;
  raise exception 'CLEAN-UPS LISTED TESTS PASSED (2/2)';
end $t$;
