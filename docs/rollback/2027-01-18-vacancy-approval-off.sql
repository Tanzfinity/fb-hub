-- Taventra Hub · Roll back of "switching off the approval of new vacancies takes two people" (20270118050010).
-- Run this before docs/rollback/2027-01-18-owner-decisions-review.sql. One person who may approve switches it off by saving again. Questions about
-- vacancies go, because without the name of the switch they would read as questions about pay; the access log keeps who switched it off and whether alone.
-- The app of before goes back with it: this app asks for a switch by name.

do $patch$
declare v_def text; v_from integer; v_to integer; r record;
begin
  v_def := pg_get_functiondef('public.hr_setup'::regproc);
  v_from := strpos(v_def, $a$    'second_off', private.hr_second_off_state($a$); v_to := strpos(v_def, $a$    'settings', jsonb_build_object($a$);
  if v_from = 0 or v_to < v_from then raise exception 'hr_setup is not as expected'; end if;
  execute left(v_def, v_from - 1) || $b$    'second_off', jsonb_build_object(
      'can_ask', (select auth.uid()) in (select private.hr_second_off_people(p_org)),
      'others', case when v_all then (select coalesce(jsonb_agg(private.person_name(p.preferred_name, p.full_name) order by lower(private.person_name(p.preferred_name, p.full_name)), p.id), '[]'::jsonb)
                 from private.hr_second_off_people(p_org) u join public.profiles p on p.id = u where u <> (select auth.uid())) else '[]'::jsonb end,
      'waiting', case when v_all then (select jsonb_build_object('id', w.id, 'asked_at', w.asked_at, 'mine', w.asked_by is not distinct from (select auth.uid()),
                          'by_name', private.person_name(p.preferred_name, p.full_name))
                 from private.hr_second_off w left join public.profiles p on p.id = w.asked_by where w.organisation_id = p_org and w.state = 'waiting') end),
$b$ || substr(v_def, v_to);

  v_def := pg_get_functiondef('public.hr_save_setup'::regproc);
  for r in select * from (values
    ($a$  if o.vacancy_approval and not s.vacancy_approval then
    raise exception 'Switching off the approval of vacancies takes two people. Ask for it in HR set-up.' using errcode = 'P0001';
  end if;
$a$, ''),
    ($a$  -- which choices, never what they were set to
$a$, $b$  if o.vacancy_approval and not s.vacancy_approval then
    perform private.notify(p_org, x.u, 'hr.approval_off', 'An approval step was switched off', 'Open HR set-up to see it. If you did not expect this, ask who changed it.', '/staff/hr-setup')
    from private.members_with_permission(p_org, 'hr.approve') x(u);
  end if;
  -- which choices, never what they were set to
$b$)) x(old_text, new_text) loop
    if length(v_def) - length(replace(v_def, r.old_text, '')) <> length(r.old_text) then raise exception 'hr_save_setup is not as expected: %', r.old_text; end if;
    v_def := replace(v_def, r.old_text, r.new_text);
  end loop;
  execute v_def;
end $patch$;
drop function private.hr_second_off_state(uuid, text, boolean);
drop function public.hr_ask_second_off(uuid, boolean, text);

CREATE OR REPLACE FUNCTION public.hr_ask_second_off(p_org uuid, p_alone boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid constant uuid := (select auth.uid()); w private.hr_second_off; v_others boolean; v_on boolean;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.approve') or not private.hr_can(p_org, 'hr.view') or v_uid not in (select private.hr_second_off_people(p_org)) then
    raise exception 'You cannot switch this off.' using errcode = '42501';
  end if;
  select pay_second_person into v_on from private.hr_settings where organisation_id = p_org for update;
  if not coalesce(v_on, false) then raise exception 'This is switched off already. Load the page again.' using errcode = 'P0001'; end if;
  v_others := exists (select 1 from private.hr_second_off_people(p_org) u where u <> v_uid);
  if not v_others and not coalesce(p_alone, false) then
    raise exception 'Nobody else here can confirm this. Tick the box to switch it off yourself. The record will say so.' using errcode = 'P0001';
  end if;
  select * into w from private.hr_second_off where organisation_id = p_org and state = 'waiting';
  -- a question of somebody who may no longer ask makes room for a new one
  if w.id is not null and w.asked_by is distinct from v_uid and (w.asked_by is null or w.asked_by not in (select private.hr_second_off_people(p_org))) then
    update private.hr_second_off set state = 'refused', decided_by = v_uid, decided_at = now() where id = w.id;
    w := null;
  end if;
  if w.id is not null and w.asked_by is distinct from v_uid then
    raise exception 'Somebody else asked for this already. Load the page again to answer.' using errcode = 'P0001';
  end if;
  if w.id is null then
    insert into private.hr_second_off (organisation_id, asked_by) values (p_org, v_uid) returning * into w;
    if v_others then
      perform private.hr_log(p_org, null, 'ask_second_off');
      perform private.notify(p_org, u, 'hr.second_off', 'Somebody asks to switch off an approval step', 'Open HR set-up to confirm or refuse. It stays on until you do.', '/staff/hr-setup')
      from private.hr_second_off_people(p_org) u;
    end if;
  end if;
  if not v_others then perform private.hr_second_off_do(w, true); end if;
  return w.id;
end;
$function$;
revoke all on function public.hr_ask_second_off(uuid, boolean) from public, anon;
grant execute on function public.hr_ask_second_off(uuid, boolean) to authenticated;

CREATE OR REPLACE FUNCTION private.hr_second_off_do(w private.hr_second_off, p_alone boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update private.hr_second_off set state = 'confirmed', decided_by = (select auth.uid()), decided_at = now(), one_person = p_alone where id = w.id;
  update private.hr_settings set pay_second_person = false, version = version + 1, updated_by = (select auth.uid()), updated_at = now() where organisation_id = w.organisation_id;
  perform private.notify(w.organisation_id, x.u, 'hr.approval_off', 'An approval step was switched off', 'Open HR set-up to see it. If you did not expect this, ask who changed it.', '/staff/hr-setup')
  from private.members_with_permission(w.organisation_id, 'hr.approve') x(u);
  perform private.hr_log(w.organisation_id, null, 'save_setup', jsonb_build_object('changed', '["pay_second_person"]'::jsonb) || case when p_alone then '{"one_person": true}'::jsonb else '{}'::jsonb end);
end;
$function$;

delete from private.hr_second_off where what <> 'pay_second_person';
drop index private.hr_second_off_waiting_key;
alter table private.hr_second_off drop column what;
create unique index hr_second_off_waiting_key on private.hr_second_off (organisation_id) where state = 'waiting';
