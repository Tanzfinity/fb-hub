-- Taventra Hub · database catalogue security test (Phase 8B, 04/12/2026).
-- Scans every table, policy, function, foreign key and storage bucket, so a new migration
-- that forgets a rule fails here even before its own tests are written.
-- Read-only. success → "CATALOGUE TESTS PASSED (8/8)". Any database.
do $t$
declare
  bad text;
  passed int := 0;
  -- The only privileged functions anonymous visitors may call (public pages):
  -- invitation lookup, Request access, the clock-in tablet, and the integration webhook
  -- intake (signature checked inside; 20261209400200).
  anon_ok text[] := array['record_app_fault', 'get_invitation', 'request_access', 'access_challenge', 'kiosk_info', 'kiosk_clock', 'kiosk_identify',
                             'integration_webhook_intake',
                             -- spa online booking on a business's website (20261225100010 to 100030)
                             'spa_public_menu', 'spa_public_times', 'spa_public_frame', 'spa_public_challenge',
                             'spa_public_request', 'spa_public_view', 'spa_public_cancel',
                             -- events enquiries from a business's website (20261230100010)
                             'ev_public_form', 'ev_public_frame', 'ev_public_challenge', 'ev_public_enquire',
                             'ev_public_document', 'ev_public_accept',
                             -- a business's job page (20270117050200 and 050300)
                             'job_public_page', 'job_public_apply', 'job_public_status',
                             -- the personal link of a demo (20270120010040)
                             'demo_link', 'demo_open_sample', 'demo_make_account'];
  -- Public tables with RLS on and deliberately no policy (reached only through functions).
  no_policy_ok text[] := array['clock_pins'];
begin
  -- K1 every table in public and private has row level security switched on
  select string_agg(n.nspname || '.' || c.relname, ', ') into bad
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'private') and c.relkind in ('r', 'p') and not c.relrowsecurity;
  if bad is not null then raise exception 'CATALOGUE TEST FAILED: K1 no RLS on %', bad; end if;
  passed := passed + 1;

  -- K2 every public table has at least one policy (unless listed above)
  select string_agg(c.relname, ', ') into bad
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relname <> all (no_policy_ok)
    and not exists (select 1 from pg_policy p where p.polrelid = c.oid);
  if bad is not null then raise exception 'CATALOGUE TEST FAILED: K2 no policy on %', bad; end if;
  passed := passed + 1;

  -- K3 no policy applies to anonymous visitors or to every role
  select string_agg(c.relname || '.' || p.polname, ', ') into bad
  from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'private')
    and (0 = any (p.polroles) or 'anon'::regrole::oid = any (p.polroles));
  if bad is not null then raise exception 'CATALOGUE TEST FAILED: K3 policy open to anon/public: %', bad; end if;
  passed := passed + 1;

  -- K4 every SECURITY DEFINER function pins search_path to ''
  select string_agg(n.nspname || '.' || p.proname, ', ') into bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and p.prosecdef
    and not coalesce(p.proconfig @> array['search_path=""'], false);
  if bad is not null then raise exception 'CATALOGUE TEST FAILED: K4 definer without search_path: %', bad; end if;
  passed := passed + 1;

  -- K5 anonymous visitors can run only the listed privileged functions, and nothing in private
  select string_agg(n.nspname || '.' || p.proname, ', ') into bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private')
    and has_function_privilege('anon', p.oid, 'execute')
    and (n.nspname = 'private' or (p.prosecdef and p.proname <> all (anon_ok)));
  if bad is not null then raise exception 'CATALOGUE TEST FAILED: K5 anon can execute %', bad; end if;
  passed := passed + 1;

  -- K6 every privileged public function that signed-in users can call checks who is calling
  -- (a heuristic: the body must use auth.uid(), a permission helper or raise 42501)
  select string_agg(p.proname, ', ') into bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef and p.proname <> all (anon_ok)
    and has_function_privilege('authenticated', p.oid, 'execute')
    and p.prosrc !~* '(auth\.uid|has_permission|private\.(can_|fin_require_|hr_can|hr_case_get|hr_changes_get|hr_report_find|hr_vacancy_for|hr_applicant_for|hr_interview_for|hr_paper_for|st_can|require|assert|check_|ensure|member|is_|rls_|my_|current_|caller|workspace|org_|ev_require_manage|ev_document_for_manager|ev_event_for_documents|ev_require_invoices|ev_event_for_invoices|ev_invoice_for_holder)|42501|is_platform_admin)';
  if bad is not null then raise exception 'CATALOGUE TEST FAILED: K6 no caller check in %', bad; end if;
  passed := passed + 1;

  -- K7 every foreign key has an index starting with its columns
  select string_agg(n.nspname || '.' || t.relname || ' (' || c.conname || ')', ', ') into bad
  from pg_constraint c join pg_class t on t.oid = c.conrelid join pg_namespace n on n.oid = t.relnamespace
  where c.contype = 'f' and n.nspname in ('public', 'private')
    and not exists (
      select 1 from pg_index i
      where i.indrelid = c.conrelid
        and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] @> c.conkey
        and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] <@ c.conkey);
  if bad is not null then raise exception 'CATALOGUE TEST FAILED: K7 foreign key without index: %', bad; end if;
  passed := passed + 1;

  -- K8 every storage bucket is private
  select string_agg(id, ', ') into bad from storage.buckets where public;
  if bad is not null then raise exception 'CATALOGUE TEST FAILED: K8 public bucket %', bad; end if;
  passed := passed + 1;

  raise exception 'CATALOGUE TESTS PASSED (%/8)', passed;
end;
$t$;
