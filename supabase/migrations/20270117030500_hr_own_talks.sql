-- Taventra Hub · A one-to-one or review stays between the two who talked (owner, 29/12/2026).
--
--  * Read by the person and the manager who held it. Not by another manager of the same department, a general manager or a new
--    manager. After somebody has left, by HR, as before. Improvement plans, goals and feedback are unchanged.
--  * A business can share them with the person's other managers (HR set-up, off at first). That counts for talks begun after it
--    is switched on: what was written before was written for two people. Switched off again, all are private.
--  * Other managers still see that a talk took place and when (hr_growing_list), so that nobody is forgotten or asked twice.
-- Test: supabase/tests/hr_meetings_test.sql, M9. Rollback: docs/rollback/2027-01-17-hr-growing.sql.
alter table private.hr_settings add column share_one_to_ones boolean not null default false;
alter table private.hr_meetings add column shared boolean not null default false;

create function private.tg_hr_meeting_shared()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.shared := new.kind <> 'improvement' and coalesce((select s.share_one_to_ones from private.hr_settings s where s.organisation_id = new.organisation_id), false);
  return new;
end;
$$;
revoke all on function private.tg_hr_meeting_shared() from public, anon, authenticated;
create trigger hr_meetings_shared before insert on private.hr_meetings for each row execute function private.tg_hr_meeting_shared();

create or replace function private.hr_meeting_seen(m private.hr_meetings, p_side text)
returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if m.id is null or p_side is null then return false; end if;
  if p_side = 'self' then return true; end if;
  if m.kind <> 'improvement' then
    return private.hr_has_left(m.membership_id)
        or p_side = 'manager' and (m.by_user is not distinct from (select auth.uid())
             or m.shared and exists (select 1 from private.hr_settings s where s.organisation_id = m.organisation_id and s.share_one_to_ones));
  end if;
  if p_side = 'hr' or m.by_user = (select auth.uid()) then return true; end if;
  return exists (select 1 from public.memberships me join public.memberships them on them.id = m.membership_id
                 where me.organisation_id = m.organisation_id and me.user_id = (select auth.uid()) and me.role_id <> them.role_id)
      or private.hr_can_person(m.membership_id, 'hr.view');
end;
$$;

do $mig$
declare
  r record; d text;
begin
  for r in select * from (values
    ('private.hr_settings_of(uuid)', 's.service_reminder := true;', 's.share_one_to_ones := false; s.service_reminder := true;'),
    ('public.hr_setup(uuid)', $a$'service_reminder', s.service_reminder,$a$, $a$'share_one_to_ones', s.share_one_to_ones, 'service_reminder', s.service_reminder,$a$),
    ('public.hr_save_setup(uuid,integer,jsonb)', 'one_to_one_every_weeks,service_reminder,', 'one_to_one_every_weeks,share_one_to_ones,service_reminder,'),
    ('public.hr_save_setup(uuid,integer,jsonb)', 'pay_second_person,service_reminder,survey_written}', 'pay_second_person,share_one_to_ones,service_reminder,survey_written}'),
    ('public.hr_save_setup(uuid,integer,jsonb)', $a$  if p_payload ? 'survey_written' then$a$, $a$  if p_payload ? 'share_one_to_ones' then s.share_one_to_ones := (p_payload ->> 'share_one_to_ones')::boolean; end if;
  if p_payload ? 'survey_written' then$a$),
    ('public.hr_save_setup(uuid,integer,jsonb)', 'service_reminder = s.service_reminder,', 'share_one_to_ones = s.share_one_to_ones, service_reminder = s.service_reminder,'),
    -- five planned talks for each manager: one can't tidy up another's
    ('public.hr_plan_meeting(uuid,text,timestamptz)', 'm.held_on is null and m.cancelled_at is null) >= 5', 'm.held_on is null and m.cancelled_at is null and private.hr_meeting_seen(m, v_side)) >= 5'),
    ('public.hr_growing(uuid)', $a$'cancelled', m.cancelled_at is not null,$a$, $a$'cancelled', m.cancelled_at is not null, 'shared', m.shared and s.share_one_to_ones,$a$),
    ('public.hr_growing(uuid)', $a$'one_to_one_every_weeks', s.one_to_one_every_weeks,$a$, $a$'one_to_one_every_weeks', s.one_to_one_every_weeks, 'share_one_to_ones', s.share_one_to_ones,
      -- that there is a talk with somebody else, never what kind of words are in it
      'others_talked', v_side = 'manager' and exists (select 1 from private.hr_meetings m where m.membership_id = p_membership and m.kind <> 'improvement' and m.cancelled_at is null and m.id <> all (v_meetings)),$a$)
  ) x(f, was, now) loop
    d := pg_get_functiondef(r.f::regprocedure);
    if (length(d) - length(replace(d, r.was, ''))) <> length(r.was) then raise exception '% is not the expected version (%); nothing changed.', r.f, r.was; end if;
    execute replace(d, r.was, r.now);
  end loop;
end
$mig$;
