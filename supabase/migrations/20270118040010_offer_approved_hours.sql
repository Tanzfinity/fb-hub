-- Taventra Hub · Offers above the approved pay: two ways round it closed (review of the owner's decisions of 30/12/2026).
-- 1. An hour and a year were compared with the hours that the vacancy says now. Hours can be changed without asking again, so whoever makes the
--    offer could write other hours first. The hours that were approved are kept (approved_hours) and are the ones that count.
-- 2. An offer written while the approval of vacancies was switched off could still go out after it was switched on again. It is written again
--    then, and waits, because nobody approved that vacancy.
-- Tests: supabase/tests/hr_offer_pay_test.sql (O15, O16). Roll back: docs/rollback/2027-01-18-owner-decisions-review.sql

alter table private.hr_vacancies add column approved_hours text;
update private.hr_vacancies set approved_hours = hours where decided_at is not null;

create function private.tg_hr_vacancy_approved_hours() returns trigger
language plpgsql security definer set search_path = ''
as $function$
begin
  if new.decided_at is null then new.approved_hours := null;
  elsif tg_op = 'INSERT' or new.decided_at is distinct from old.decided_at then new.approved_hours := new.hours; end if;
  return new;
end;
$function$;
revoke all on function private.tg_hr_vacancy_approved_hours() from public, anon, authenticated, service_role;
create trigger hr_vacancies_approved_hours before insert or update on private.hr_vacancies for each row execute function private.tg_hr_vacancy_approved_hours();

do $patch$
declare r record; v_def text;
begin
  for r in select * from (values
    ('private.hr_offer_above', 2, 'private.hr_week_hours(v.hours)', 'private.hr_week_hours(v.approved_hours)'),
    ('public.hr_applicant', 1, 'private.hr_week_hours(v.hours)', 'private.hr_week_hours(v.approved_hours)'),
    ('public.hr_vacancies_list', 1, 'private.hr_week_hours(v.hours)', 'private.hr_week_hours(v.approved_hours)'),
    ('public.hr_hire_check', 1, $a$    if v.state <> 'open' or$a$, $b$    if a.offer_state is null and v.decided_at is null and (private.hr_settings_of(a.organisation_id)).vacancy_approval then raise exception 'Nobody approved this vacancy. Save the offer again, then somebody else can approve it.' using errcode = 'P0001'; end if;
    if v.state <> 'open' or$b$),
    ('public.hr_hire_finish', 1, $a$  if a.stage not in ('offer', 'hired') or$a$, $b$  if v_first and a.stage = 'offer' and a.offer_state is null and v.decided_at is null and (private.hr_settings_of(a.organisation_id)).vacancy_approval then raise exception 'Nobody approved this vacancy. Save the offer again, then somebody else can approve it.' using errcode = 'P0001'; end if;
  if a.stage not in ('offer', 'hired') or$b$)) x(fn, n, old_text, new_text) loop
    v_def := pg_get_functiondef(r.fn::regproc);
    if length(v_def) - length(replace(v_def, r.old_text, '')) <> r.n * length(r.old_text) then raise exception '% is not as expected', r.fn; end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end $patch$;
