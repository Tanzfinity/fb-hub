-- Taventra Hub · A job position with vacancies can be archived, not deleted (independent review of hiring).
-- Deleting one took its vacancies with it, and every applicant, score and note, also those kept for a claim, for anybody with people.manage.
-- job_position_delete: from 20261222120000, with one more check. Test: supabase/tests/hr_hiring_review_test.sql (V7).
create or replace function public.job_position_delete(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_org uuid;
begin
  select organisation_id into v_org from public.job_positions where id = p_id;
  if v_org is null or (select auth.uid()) is null or not private.has_permission(v_org, 'people.manage') then
    raise exception 'You do not have permission to manage job positions.' using errcode = '42501';
  end if;
  if exists (select 1 from public.employee_assignments where job_position_id = p_id) then
    raise exception 'Someone has this job position. Archive it instead.' using errcode = 'P0001';
  end if;
  if exists (select 1 from private.hr_vacancies where position_id = p_id) then
    raise exception 'This job position has a vacancy. Archive it instead.' using errcode = 'P0001';
  end if;
  delete from public.job_positions where id = p_id;
end;
$$;
