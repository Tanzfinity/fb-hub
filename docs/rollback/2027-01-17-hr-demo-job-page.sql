-- Taventra Hub · Roll back of the closed job page of the shared example business (20270117090220).
create or replace function private.hr_job_org(p_slug text)
returns uuid
language sql
stable security definer
set search_path = ''
as $$
  select o.id from private.hr_job_pages j
  join public.organisations o on o.id = j.organisation_id and o.archived_at is null and o.suspended_at is null
  where j.slug = p_slug and private.hr_part_on(o.id, 'job_page')
    and (o.is_demo or exists (select 1 from private.app_settings a where a.key = 'jobs_public' and a.value = 'on'));
$$;
revoke all on function private.hr_job_org(text) from public, anon, authenticated;
