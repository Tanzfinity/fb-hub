-- Taventra Hub · Roll back of HR Stage E "Hiring" (20270117050100 to 20270117050500, and 20270117055010 to 20270117055050).
-- Put the app back to its earlier version first: the new screens and the public job page call these functions. Take the Edge Function
-- applicant-file down too (Dashboard, Edge Functions).
-- What is lost for good: every vacancy, applicant, note, score and count, and papers of new starters that nobody checked yet.
-- People who were hired, their invitations, contracts and checked documents stay.
-- Files in the bucket applicant-files are queued by the trigger; run storage-purge before the bucket goes (Dashboard, Storage).

-- 20270117055010 to 20270117055030 (independent review) changed functions that go below. Their own way back is the earlier definition in
-- 20270117050300 and 20270117050500, but that opens the faults again. 20270117055050 is a line in private.hr_job_names, which goes below.

-- 20270117055040_job_position_with_vacancies: the function reads private.hr_vacancies, which goes below
do $$
declare
  d text := pg_catalog.pg_get_functiondef('public.job_position_delete(uuid)'::regprocedure);
  o text := E'\n  if exists (select 1 from private.hr_vacancies where position_id = p_id) then\n    raise exception ''This job position has a vacancy. Archive it instead.'' using errcode = ''P0001'';\n  end if;';
begin
  if position(o in d) = 0 then raise exception 'job_position_delete is not the expected version; nothing changed.'; end if;
  execute replace(d, o, '');
end;
$$;

-- 20270117050500_hr_hired
do $$
declare d text; o text;
begin
  d := pg_catalog.pg_get_functiondef('public.accept_invitation(text)'::regprocedure); o := E'\n  perform private.hr_joined(v_inv.id, v_membership);';
  if position(o in d) = 0 then raise exception 'accept_invitation is not the expected version; nothing changed.'; end if;
  execute replace(d, o, '');
  d := pg_catalog.pg_get_functiondef('public.hr_my_pages(uuid)'::regprocedure);
  o := E',\n    ''interviews'', jsonb_array_length(public.hr_my_interviews(p_org)), ''starter'', private.hr_is_starter(private.my_membership(p_org))';
  if position(o in d) = 0 then raise exception 'hr_my_pages is not the expected version; nothing changed.'; end if;
  execute replace(d, o, '');
  delete from private.hr_starter_papers;                 -- queues the files
  d := pg_catalog.pg_get_functiondef('public.storage_purge_due(integer)'::regprocedure);
  o := E'\n    and not (q.bucket_id = ''staff-docs'' and exists (select 1 from private.hr_starter_papers s where s.path = q.path))';
  if position(o in d) = 0 then raise exception 'storage_purge_due is not the expected version; nothing changed.'; end if;
  d := replace(d, o, ''); o := E'\n    and not (q.bucket_id = ''applicant-files'' and exists (select 1 from private.hr_applications a where a.file_path = q.path))';
  if position(o in d) = 0 then raise exception 'storage_purge_due is not the expected version; nothing changed.'; end if;
  execute replace(d, o, '');
end;
$$;
create or replace function private.hr_purge_right_to_work(p_today date, p_limit integer) returns integer
language sql security definer set search_path = '' as $$ select private.hr_purge_documents('right_to_work', p_today, p_limit); $$;
drop policy "New starters can send the paper they just announced" on storage.objects;
drop policy "People who hire can read an applicant's file they just opened" on storage.objects;
update private.hr_retention_kinds set purge_fn = null where kind = 'applicants';
delete from private.hr_holds where kind = 'applicants';
delete from private.hr_applications;                     -- queues the files

-- Every function of the five migrations, then the tables
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.proname in (
      'applicant_file_claim', 'applicant_file_stored', 'job_public_page', 'job_public_apply', 'job_public_status', 'people_room', 'rls_applicant_files_opened', 'rls_starter_paper_paths',
      'tg_hr_application_gone', 'tg_hr_starter_paper_gone', 'hr_add_applicant', 'hr_applicant', 'hr_applicant_for', 'hr_applicant_is', 'hr_applicant_until', 'hr_applicant_works_here', 'hr_applicants_board',
      'hr_applied_myself', 'hr_ask_approvers', 'hr_ask_vacancy', 'hr_can_hire', 'hr_check_starter_paper', 'hr_contact', 'hr_decide_vacancy', 'hr_delete_applicant', 'hr_digits', 'hr_drop_applicants',
      'hr_fill_items', 'hr_give_scores', 'hr_hire', 'hr_hire_check', 'hr_hire_choices', 'hr_hire_finish', 'hr_hiring_results', 'hr_hold_applicant', 'hr_interview_for', 'hr_interview_json',
      'hr_interviewers_for', 'hr_is_starter', 'hr_job_org', 'hr_job_page', 'hr_joined', 'hr_keep_until', 'hr_make_offer', 'hr_move_applicant', 'hr_my_interview', 'hr_my_interviews', 'hr_my_starter',
      'hr_next_interview', 'hr_note_applicant', 'hr_open_applicant_file', 'hr_open_starter_paper', 'hr_paper_for', 'hr_place_ok', 'hr_place_people', 'hr_plain', 'hr_purge_applicants', 'hr_save_interview',
      'hr_save_job_page', 'hr_starter', 'hr_starter_paper_sent', 'hr_starter_paper_start', 'hr_starter_steps', 'hr_step', 'hr_take_application', 'hr_take_back_offer', 'hr_vacancies_list',
      'hr_vacancy_for', 'hr_vacancy_hired', 'hr_vacancy_switch') loop
    execute format('drop function %s cascade', f);
  end loop;
end;
$$;
drop table private.hr_starter_papers, private.hr_applicant_counts, private.hr_scores, private.hr_interviews, private.hr_applicant_steps, private.hr_applications, private.hr_applicants,
  private.hr_job_pages, private.hr_job_names, private.hr_vacancies;
delete from private.app_settings where key = 'jobs_public';
-- the access log keeps its lines, so the new actions stay in private.hr_log_actions
