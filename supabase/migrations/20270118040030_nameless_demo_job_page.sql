-- Taventra Hub · The public can't open the job page of a demo that a nameless visitor started (review of the owner's decisions of 30/12/2026).
-- /demo gives anybody a business with HR for 24 hours, without an email address. HR set-up asked for two-step sign-in; demos no longer do. So anybody
-- could put a job page on our address with their own words and collect real people's names, phone numbers and CVs. A demo whose people have a
-- proper sign-in keeps its page, the shared example has none (20270117090220), and real businesses are as before.
-- Test: supabase/tests/demo_two_step_test.sql (T19). Roll back: docs/rollback/2027-01-18-owner-decisions-review.sql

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
    and (o.is_demo and not exists (select 1 from public.memberships m join auth.users u on u.id = m.user_id where m.organisation_id = o.id and u.is_anonymous)
         or not o.is_demo and exists (select 1 from private.app_settings a where a.key = 'jobs_public' and a.value = 'on'));
$$;
revoke all on function private.hr_job_org(text) from public, anon, authenticated;
