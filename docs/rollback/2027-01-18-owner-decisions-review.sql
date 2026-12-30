-- Taventra Hub · Roll back of the review of the owner's decisions of 30/12/2026 (20270118040010 to 20270118040040).
-- Run docs/rollback/2027-01-18-vacancy-approval-off.sql first, then this, then docs/rollback/2027-01-18-owner-decisions.sql. No record is lost; the app needs no change for it.

-- 20270118040040_shared_demo_people
drop trigger aa_shared_demo on public.memberships;
drop trigger aa_shared_demo on public.staff_profiles;
drop trigger aa_shared_demo on public.spa_consult_form_versions;
drop trigger aa_shared_demo on public.spa_consent_form_versions;
drop trigger aa_shared_demo on public.spa_consents;
drop trigger aa_shared_demo on public.spa_settings;

-- 20270118040030_nameless_demo_job_page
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

-- 20270118040020_pay_moved_property
CREATE OR REPLACE FUNCTION private.pay_same_days(p_org uuid, p_from date, p_to date, p_scope text, p_members uuid[], p_not uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from private.pay_runs o where o.organisation_id = p_org and o.state = 'made' and o.id is distinct from p_not
                 and o.from_on <= p_to and o.to_on >= p_from and o.members && p_members
                 and not (o.scope like 'loc:%' and p_scope like 'loc:%' and o.scope <> p_scope));
$function$

;

-- 20270118040010_offer_approved_hours
do $patch$
declare r record; v_def text;
begin
  for r in select * from (values
    ('private.hr_offer_above', 2, 'private.hr_week_hours(v.approved_hours)', 'private.hr_week_hours(v.hours)'),
    ('public.hr_applicant', 1, 'private.hr_week_hours(v.approved_hours)', 'private.hr_week_hours(v.hours)'),
    ('public.hr_vacancies_list', 1, 'private.hr_week_hours(v.approved_hours)', 'private.hr_week_hours(v.hours)'),
    ('public.hr_hire_check', 1, $a$    if a.offer_state is null and v.decided_at is null and (private.hr_settings_of(a.organisation_id)).vacancy_approval then raise exception 'Nobody approved this vacancy. Save the offer again, then somebody else can approve it.' using errcode = 'P0001'; end if;
$a$, ''),
    ('public.hr_hire_finish', 1, $a$  if v_first and a.stage = 'offer' and a.offer_state is null and v.decided_at is null and (private.hr_settings_of(a.organisation_id)).vacancy_approval then raise exception 'Nobody approved this vacancy. Save the offer again, then somebody else can approve it.' using errcode = 'P0001'; end if;
$a$, '')) x(fn, n, old_text, new_text) loop
    v_def := pg_get_functiondef(r.fn::regproc);
    if length(v_def) - length(replace(v_def, r.old_text, '')) <> r.n * length(r.old_text) then raise exception '% is not as expected', r.fn; end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end $patch$;
drop trigger hr_vacancies_approved_hours on private.hr_vacancies;
drop function private.tg_hr_vacancy_approved_hours();
alter table private.hr_vacancies drop column approved_hours;
