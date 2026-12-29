-- Taventra Hub · Roll back of HR Stage B "Safe to speak" (20270117020100 to 20270117020400) and of its review (20270117025010 to 20270117025080).
-- Put the app back to its earlier version first: the new screens call these functions.
-- What is lost for good: every case, report, message, case file record and accident record. Accident records must be kept
-- 3 years by law, and a report of harassment may be needed in a claim: the business must export them first.
-- Files in the bucket hr-case-files are queued by the trigger; run storage-purge before the bucket goes (Dashboard, Storage).

-- 20270117025080_hr_cases_keep: after this a shorter time deletes older closed cases at once.
drop trigger hr_retention_cases_keep on private.hr_retention;
drop trigger hr_cases_reopened on private.hr_cases;
drop function private.tg_hr_cases_keep(), private.tg_hr_case_reopened();

-- 20270117025060_hr_own_letter (Papers stays: only the check on somebody's own letter goes)
do $$
declare f text; d text; o text;
begin
  foreach f in array array['public.hr_delete_draft(uuid)', 'public.hr_take_back_letter(uuid)'] loop
    d := pg_get_functiondef(f::regprocedure);
    o := substring(d from '  if l\.membership_id is not distinct from private\.my_membership.*?  end if;\n');
    if o is null then raise exception '% is not the expected version', f; end if;
    execute replace(d, o, '');
  end loop;
end;
$$;
-- 20270117025010 to 20270117025050 and 25070: what they changed goes with the tables and functions below. These two are only theirs.
drop function private.hr_name_can_mean(text, uuid), private.hr_name_words(text);

-- 20270117020400_hr_accidents
update private.hr_retention_kinds set purge_fn = null where kind in ('accidents', 'cases');
drop function public.hr_my_pages(uuid), public.hr_report_accident(uuid, jsonb, jsonb), public.hr_add_accident(uuid, jsonb), public.hr_accidents_list(uuid), public.hr_accident(uuid),
  public.hr_my_accidents(uuid), public.hr_save_accident(uuid, integer, jsonb), private.hr_accident_json(private.hr_accidents), public.hr_accident_prompts(jsonb),
  private.hr_accident_put(private.hr_accidents, jsonb, text[]), private.hr_accident_reach(uuid, uuid), private.hr_accident_days(date, date), private.hr_purge_accidents(date, integer);
drop table private.hr_accident_changes, private.hr_accidents;
-- the access log keeps its lines, so its three actions stay in private.hr_log_actions

-- 20270117020300_hr_speak_up
select cron.unschedule('hr-case-morning');
drop function public.hr_report_choose_reader(uuid, uuid, text, uuid), public.hr_report_reply(uuid, uuid, text, text), public.hr_report_by_code(uuid, text), public.hr_my_reports(uuid),
  public.hr_speak_up(uuid, jsonb, uuid), public.hr_speak_up_readers(uuid, uuid[], uuid), private.hr_case_morning(date), private.hr_report_view(private.hr_cases),
  private.hr_report_read_now(private.hr_cases), private.hr_report_find(uuid, uuid, text), private.hr_speak_readers(uuid, uuid[], uuid, text[]), private.hr_speak_code_hash(text),
  private.hr_speak_hash(text), private.hr_speak_code(uuid);
drop table private.hr_case_tries;

-- 20270117020200_hr_case_files
drop policy "Case handlers can upload to their open cases" on storage.objects;
drop policy "Case handlers can read a file they just opened" on storage.objects;
drop function public.hr_case_add_file(uuid, text, text), public.hr_case_open_file(uuid), public.hr_case_remove_file(uuid), private.rls_hr_case_folders(), private.rls_hr_case_files_opened();
delete from private.hr_case_files;                       -- queues the files
drop table private.hr_case_files;
drop function private.tg_hr_case_file_gone();
create or replace function public.storage_purge_due(p_limit integer)
returns table (id bigint, bucket_id text, path text)
language sql stable security definer set search_path = '' as $$
  -- Never a file a record still refers to.
  select q.id, q.bucket_id, q.path from private.storage_purge_queue q
  where q.done_at is null
    and not (q.bucket_id = 'staff-docs' and exists (select 1 from private.staff_documents d where d.path = q.path))
  order by q.id
  limit least(greatest(coalesce(p_limit, 100), 1), 1000);
$$;
-- The queue's check on bucket names stays open, so that the queued case files are still deleted.

-- 20270117020100_hr_cases
delete from private.hr_holds where kind = 'cases';
drop trigger memberships_hr_handler_left on public.memberships;
drop trigger memberships_hr_handler_gone on public.memberships;
drop function private.tg_hr_case_handler_left();
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p
           where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
             and (p.proname ~ '^hr_cases?(_|$)' or p.proname in ('hr_can_open_case', 'hr_purge_cases')) loop
    execute format('drop function %s cascade', f);
  end loop;
end;
$$;
drop table private.hr_case_log, private.hr_case_messages, private.hr_case_notes, private.hr_case_steps, private.hr_case_handlers, private.hr_case_people, private.hr_cases;
drop function private.tg_hr_case_number();                 -- 20270117025050
