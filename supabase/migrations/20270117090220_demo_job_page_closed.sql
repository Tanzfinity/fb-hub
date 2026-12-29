-- Taventra Hub · HR: the public can't open a job page of the shared example business.
-- Strangers use its sign-in. With two-step sign-in one of them could switch the job page on, write anything on an address that everybody can open,
-- and collect real applicants. Somebody's own trial demo keeps its job page. Page, status and applying all find the business here.
create or replace function private.hr_job_org(p_slug text)
returns uuid
language sql
stable security definer
set search_path = ''
as $$
  select o.id from private.hr_job_pages j
  join public.organisations o on o.id = j.organisation_id and o.archived_at is null and o.suspended_at is null
  where j.slug = p_slug and private.hr_part_on(o.id, 'job_page')
    and not exists (select 1 from private.showcase_demo d where d.organisation_id = o.id)
    and (o.is_demo or exists (select 1 from private.app_settings a where a.key = 'jobs_public' and a.value = 'on'));
$$;
revoke all on function private.hr_job_org(text) from public, anon, authenticated;
