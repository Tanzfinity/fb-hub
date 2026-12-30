-- Taventra Hub · Switching off "Pay changes need a second person" takes two people (owner decision of 30/12/2026).
-- One person who may approve, for the whole business, asks; another such person confirms or refuses. It stays on until then.
-- When nobody else can confirm, the rule of Finance's budgets and big purchases holds: the person is asked first, may do it alone,
-- and the record says so for good. Switching it on needs one person, as before.
-- Roll back: docs/rollback/2027-01-18-owner-decisions.sql

create table private.hr_second_off (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  asked_by uuid references public.profiles(id) on delete set null,
  asked_at timestamptz not null default now(),
  state text not null default 'waiting' check (state in ('waiting', 'confirmed', 'refused', 'taken_back')),
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  -- nobody else could confirm it
  one_person boolean not null default false,
  check ((state = 'waiting') = (decided_at is null))
);
create unique index hr_second_off_waiting_key on private.hr_second_off (organisation_id) where state = 'waiting';
create index hr_second_off_org_idx on private.hr_second_off (organisation_id);
create index hr_second_off_asked_by_idx on private.hr_second_off (asked_by);
create index hr_second_off_decided_by_idx on private.hr_second_off (decided_by);
alter table private.hr_second_off enable row level security;
revoke all on private.hr_second_off from public, anon, authenticated, service_role;

-- Who may ask and who may confirm: the same people. HR set-up, every property, and the permission to approve.
create function private.hr_second_off_people(p_org uuid)
returns setof uuid
language sql stable security definer set search_path = ''
as $function$
  select m.user_id from public.memberships m
  where m.organisation_id = p_org and m.status = 'active' and m.deleted_at is null
    and (select count(*) from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key in ('hr.view', 'hr.approve', 'locations.access_all')) = 3
    and private.person_module_ok(p_org, m.user_id, 'hr_pay');
$function$;
revoke all on function private.hr_second_off_people(uuid) from public, anon, authenticated, service_role;

create function private.hr_second_off_do(w private.hr_second_off, p_alone boolean)
returns void
language plpgsql security definer set search_path = ''
as $function$
begin
  update private.hr_second_off set state = 'confirmed', decided_by = (select auth.uid()), decided_at = now(), one_person = p_alone where id = w.id;
  update private.hr_settings set pay_second_person = false, version = version + 1, updated_by = (select auth.uid()), updated_at = now() where organisation_id = w.organisation_id;
  perform private.notify(w.organisation_id, x.u, 'hr.approval_off', 'An approval step was switched off', 'Open HR set-up to see it. If you did not expect this, ask who changed it.', '/staff/hr-setup')
  from private.members_with_permission(w.organisation_id, 'hr.approve') x(u);
  perform private.hr_log(w.organisation_id, null, 'save_setup', jsonb_build_object('changed', '["pay_second_person"]'::jsonb) || case when p_alone then '{"one_person": true}'::jsonb else '{}'::jsonb end);
end;
$function$;
revoke all on function private.hr_second_off_do(private.hr_second_off, boolean) from public, anon, authenticated, service_role;

create function public.hr_ask_second_off(p_org uuid, p_alone boolean default false)
returns uuid
language plpgsql security definer set search_path = ''
as $function$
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

create function public.hr_answer_second_off(p_id uuid, p_answer text)
returns void
language plpgsql security definer set search_path = ''
as $function$
declare v_uid constant uuid := (select auth.uid()); w private.hr_second_off; v_org uuid;
begin
  select organisation_id into v_org from private.hr_second_off where id = p_id;
  if v_org is null or not private.hr_can(v_org, 'hr.approve') or not private.hr_can(v_org, 'hr.view') or v_uid not in (select private.hr_second_off_people(v_org)) then
    raise exception 'Not found.' using errcode = 'P0002';
  end if;
  perform 1 from private.hr_settings where organisation_id = v_org for update;      -- the order of hr_ask_second_off
  select * into w from private.hr_second_off where id = p_id for update;
  if p_answer is null or p_answer not in ('confirm', 'refuse', 'take_back') then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  if w.state <> 'waiting' then raise exception 'This was answered already. Load the page again.' using errcode = 'P0001'; end if;
  if p_answer = 'take_back' then
    if w.asked_by is distinct from v_uid then raise exception 'Only the person who asked can take it back.' using errcode = '42501'; end if;
    update private.hr_second_off set state = 'taken_back', decided_by = v_uid, decided_at = now() where id = w.id;
    return;
  end if;
  if w.asked_by is not distinct from v_uid then raise exception 'You asked for this, so somebody else confirms it.' using errcode = '42501'; end if;
  if p_answer = 'refuse' then
    update private.hr_second_off set state = 'refused', decided_by = v_uid, decided_at = now() where id = w.id;
    perform private.notify(v_org, w.asked_by, 'hr.second_off', 'An approval step stays on', 'Somebody refused to switch it off. Open HR set-up to see it.', '/staff/hr-setup');
    return;
  end if;
  if w.asked_by is null or w.asked_by not in (select private.hr_second_off_people(v_org)) then
    raise exception 'The person who asked can''t ask for this any more. Refuse it, then ask again.' using errcode = 'P0001';
  end if;
  perform private.hr_second_off_do(w, false);
end;
$function$;

revoke all on function public.hr_ask_second_off(uuid, boolean) from public, anon;
revoke all on function public.hr_answer_second_off(uuid, text) from public, anon;
grant execute on function public.hr_ask_second_off(uuid, boolean) to authenticated;
grant execute on function public.hr_answer_second_off(uuid, text) to authenticated;
insert into private.hr_log_actions (action) values ('ask_second_off');

-- The page hears who else can confirm and what waits.
CREATE OR REPLACE FUNCTION public.hr_setup(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s private.hr_settings;
  v_all boolean;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then
    raise exception 'You cannot see HR set-up.' using errcode = '42501';
  end if;
  s := private.hr_settings_of(p_org);
  v_all := private.has_permission(p_org, 'locations.access_all');
  return jsonb_build_object(
    'version', s.version,
    'can_edit', v_all,
    'can_switch_approvals', v_all and private.has_permission(p_org, 'hr.approve'),
    'updated_at', s.updated_at,
    -- switching the second person for pay changes off takes two people: who else could confirm, and the question that waits
    'second_off', jsonb_build_object(
      'can_ask', (select auth.uid()) in (select private.hr_second_off_people(p_org)),
      'others', case when v_all then (select coalesce(jsonb_agg(private.person_name(p.preferred_name, p.full_name) order by lower(private.person_name(p.preferred_name, p.full_name)), p.id), '[]'::jsonb)
                 from private.hr_second_off_people(p_org) u join public.profiles p on p.id = u where u <> (select auth.uid())) else '[]'::jsonb end,
      'waiting', case when v_all then (select jsonb_build_object('id', w.id, 'asked_at', w.asked_at, 'mine', w.asked_by is not distinct from (select auth.uid()),
                          'by_name', private.person_name(p.preferred_name, p.full_name))
                 from private.hr_second_off w left join public.profiles p on p.id = w.asked_by where w.organisation_id = p_org and w.state = 'waiting') end),
    'settings', jsonb_build_object(
      -- somebody limited to some properties sees the choices, not the names of people elsewhere
      'report_readers', case when v_all then to_jsonb(s.report_readers) else '[]'::jsonb end,
      'outside_name', s.outside_name, 'outside_phone', s.outside_phone,
      'reports_without_name', s.reports_without_name,
      'dpia', (select coalesce(jsonb_object_agg(e.key, jsonb_build_object('on', e.value -> 'on', 'recorded_at', e.value -> 'recorded_at',
                 'by_name', private.person_name(p.preferred_name, p.full_name))), '{}'::jsonb)
               from jsonb_each(s.dpia) e left join public.profiles p on p.id = (e.value ->> 'by')::uuid),
      'parts', (select jsonb_object_agg(x, x = any (s.parts_on)) from unnest('{cases,accidents,surveys,applicants}'::text[]) x),
      'vacancy_approval', s.vacancy_approval, 'job_page', s.job_page, 'pay_second_person', s.pay_second_person,
      'tips_by', s.tips_by, 'tips_way', s.tips_way, 'one_to_one_every_weeks', s.one_to_one_every_weeks,
      'share_one_to_ones', s.share_one_to_ones, 'service_reminder', s.service_reminder, 'service_reminder_days', s.service_reminder_days,
      'key_figures', s.key_figures, 'thanks_seen_by', s.thanks_seen_by,
      'survey_min_answers', s.survey_min_answers, 'survey_written', s.survey_written, 'help_lines', s.help_lines),
    'speak_up_on', private.hr_part_on(p_org, 'speak_up'),
    -- the chosen readers who still count
    'readers', case when v_all then (select coalesce(jsonb_agg(r), '[]'::jsonb) from private.hr_report_readers(p_org) r) else '[]'::jsonb end,
    -- who can be chosen: people who may handle cases
    'people', case when v_all then (
        select coalesce(jsonb_agg(jsonb_build_object('membership_id', m.id, 'name', private.person_name(p.preferred_name, p.full_name))
                                  order by lower(private.person_name(p.preferred_name, p.full_name)), m.id), '[]'::jsonb)
        from public.memberships m
        join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = 'hr.cases'
        left join public.profiles p on p.id = m.user_id
        where m.organisation_id = p_org and m.status = 'active' and m.deleted_at is null) else '[]'::jsonb end,
    'positions', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'name', j.name) order by lower(j.name), j.id), '[]'::jsonb)
                  from public.job_positions j where j.organisation_id = p_org and j.archived_at is null),
    'retention', (select jsonb_agg(jsonb_build_object('kind', k.kind, 'months', private.hr_keep_months(p_org, k.kind),
                    'starts_as', k.default_months, 'least', k.min_months, 'most', k.max_months, 'by_law', k.law_line is not null)
                    order by k.sort)
                  from private.hr_retention_kinds k));
end;
$function$;

-- Saving set-up can still switch it on, never off.
CREATE OR REPLACE FUNCTION public.hr_save_setup(p_org uuid, p_seen integer, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c_allowed constant text[] := '{report_readers,outside_name,outside_phone,reports_without_name,dpia,parts,vacancy_approval,job_page,pay_second_person,tips_by,tips_way,one_to_one_every_weeks,share_one_to_ones,service_reminder,service_reminder_days,key_figures,thanks_seen_by,survey_min_answers,survey_written,help_lines,retention}';
  c_parts constant text[] := '{cases,accidents,surveys,applicants}';
  c_figures constant text[] := '{checks_on_time,procedures_read,certificates_in_date,issues_on_time,bookings_served,rooms_finished}';
  c_check constant text := 'Please check the details and try again.';
  v_uid constant uuid := (select auth.uid());
  s private.hr_settings;
  o private.hr_settings;
  k text; v jsonb; e record; r record; n integer; v_day date;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') or not private.has_permission(p_org, 'locations.access_all') then
    raise exception 'You cannot change HR set-up.' using errcode = '42501';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or pg_column_size(p_payload) > 60000 then raise exception '%', c_check using errcode = 'P0001'; end if;
  for k in select jsonb_object_keys(p_payload) loop
    if k <> all (c_allowed) then raise exception '%', c_check using errcode = 'P0001'; end if;
  end loop;

  insert into private.hr_settings (organisation_id) values (p_org) on conflict do nothing;
  select * into s from private.hr_settings where organisation_id = p_org for update;
  if p_seen is distinct from s.version then
    raise exception 'Somebody else changed HR set-up in the meantime. Load the page again.' using errcode = 'P0001';
  end if;
  o := s;

  -- yes or no
  foreach k in array '{reports_without_name,vacancy_approval,pay_second_person,share_one_to_ones,service_reminder,survey_written}'::text[] loop
    if p_payload ? k and jsonb_typeof(p_payload -> k) <> 'boolean' then raise exception '%', c_check using errcode = 'P0001'; end if;
  end loop;
  -- whole numbers
  foreach k in array '{one_to_one_every_weeks,service_reminder_days,survey_min_answers}'::text[] loop
    if p_payload ? k and not (jsonb_typeof(p_payload -> k) = 'number' and p_payload ->> k ~ '^[0-9]{1,3}$')
       and not (k = 'one_to_one_every_weeks' and jsonb_typeof(p_payload -> k) = 'null') then
      raise exception '%', c_check using errcode = 'P0001';
    end if;
  end loop;
  -- words
  foreach k in array '{outside_name,outside_phone,tips_by,tips_way,thanks_seen_by}'::text[] loop
    if p_payload ? k and jsonb_typeof(p_payload -> k) not in ('string', 'null') then raise exception '%', c_check using errcode = 'P0001'; end if;
  end loop;

  if p_payload ? 'reports_without_name' then s.reports_without_name := (p_payload ->> 'reports_without_name')::boolean; end if;
  if p_payload ? 'vacancy_approval' then s.vacancy_approval := (p_payload ->> 'vacancy_approval')::boolean; end if;
  if p_payload ? 'pay_second_person' then s.pay_second_person := (p_payload ->> 'pay_second_person')::boolean; end if;
  if (o.vacancy_approval and not s.vacancy_approval or o.pay_second_person and not s.pay_second_person)
     and not private.has_permission(p_org, 'hr.approve') then
    raise exception 'Only somebody who may approve can switch an approval off.' using errcode = '42501';
  end if;
  if o.pay_second_person and not s.pay_second_person then
    raise exception 'Switching off the second person for pay changes takes two people. Ask for it in HR set-up.' using errcode = 'P0001';
  end if;
  if p_payload ? 'service_reminder' then s.service_reminder := (p_payload ->> 'service_reminder')::boolean; end if;
  if p_payload ? 'share_one_to_ones' then s.share_one_to_ones := (p_payload ->> 'share_one_to_ones')::boolean; end if;
  if p_payload ? 'survey_written' then s.survey_written := (p_payload ->> 'survey_written')::boolean; end if;
  if p_payload ? 'one_to_one_every_weeks' then
    s.one_to_one_every_weeks := (p_payload ->> 'one_to_one_every_weeks')::integer;
    if s.one_to_one_every_weeks not between 1 and 52 then raise exception 'Choose 1 to 52 weeks between one-to-ones.' using errcode = 'P0001'; end if;
  end if;
  if p_payload ? 'service_reminder_days' then
    s.service_reminder_days := (p_payload ->> 'service_reminder_days')::integer;
    if s.service_reminder_days not between 1 and 150 then raise exception 'Choose 1 to 150 days for the six-month reminder.' using errcode = 'P0001'; end if;
  end if;
  if p_payload ? 'survey_min_answers' then
    s.survey_min_answers := (p_payload ->> 'survey_min_answers')::integer;
    if s.survey_min_answers not between 5 and 50 then raise exception 'Survey results need at least 5 answers (50 at most).' using errcode = 'P0001'; end if;
  end if;
  if p_payload ? 'thanks_seen_by' then
    s.thanks_seen_by := p_payload ->> 'thanks_seen_by';
    if s.thanks_seen_by is null or s.thanks_seen_by not in ('person', 'team') then raise exception '%', c_check using errcode = 'P0001'; end if;
  end if;

  if p_payload ? 'tips_by' then s.tips_by := nullif(p_payload ->> 'tips_by', ''); end if;
  if p_payload ? 'tips_way' then s.tips_way := nullif(p_payload ->> 'tips_way', ''); end if;
  if s.tips_by not in ('we', 'tronc') or s.tips_way not in ('hours', 'equal', 'points') then raise exception '%', c_check using errcode = 'P0001'; end if;
  if s.tips_way is not null and s.tips_by is distinct from 'we' then
    if p_payload ->> 'tips_way' is not null then
      raise exception 'With an independent tronc operator, the operator decides how tips are shared.' using errcode = 'P0001';
    end if;
    s.tips_way := null;
  end if;

  if p_payload ? 'outside_name' then s.outside_name := nullif(btrim(p_payload ->> 'outside_name'), ''); end if;
  if p_payload ? 'outside_phone' then s.outside_phone := nullif(btrim(p_payload ->> 'outside_phone'), ''); end if;
  if num_nonnulls(s.outside_name, s.outside_phone) = 1 or char_length(s.outside_name) not between 2 and 80 or s.outside_phone !~ '^[0-9+() ]{3,30}$' then
    raise exception 'Give the name and the phone number of the person outside the business.' using errcode = 'P0001';
  end if;

  if p_payload ? 'report_readers' then
    v := p_payload -> 'report_readers';
    if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 20 then raise exception '%', c_check using errcode = 'P0001'; end if;
    select coalesce(array_agg(distinct m.id), '{}') into s.report_readers
    from jsonb_array_elements_text(v) x
    join public.memberships m on m.id = private.try_uuid(x) and m.organisation_id = p_org and m.status = 'active' and m.deleted_at is null
    join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = 'hr.cases';
    if cardinality(s.report_readers) <> jsonb_array_length(v) then
      raise exception 'Choose people who are allowed to handle cases, each one once.' using errcode = 'P0001';
    end if;
    if cardinality(s.report_readers) = 1 then
      raise exception 'Choose at least two people to receive confidential reports.' using errcode = 'P0001';
    end if;
  end if;

  -- the dates first, then the switches, so both can come together
  if p_payload ? 'dpia' then
    v := p_payload -> 'dpia';
    if jsonb_typeof(v) <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    for e in select * from jsonb_each_text(v) loop
      if e.key <> all (c_parts) then raise exception '%', c_check using errcode = 'P0001'; end if;
      if nullif(e.value, '') is null then
        s.dpia := s.dpia - e.key;
      else
        begin v_day := e.value::date; exception when others then raise exception '%', c_check using errcode = 'P0001'; end;
        if v_day > private.org_today(p_org) or v_day < date '2018-05-25' then
          raise exception 'The date your DPIA was signed can''t be in the future.' using errcode = 'P0001';
        end if;
        if s.dpia -> e.key ->> 'on' is distinct from v_day::text then
          s.dpia := s.dpia || jsonb_build_object(e.key, jsonb_build_object('on', v_day, 'by', v_uid, 'recorded_at', now()));
        end if;
      end if;
    end loop;
  end if;
  if p_payload ? 'parts' then
    v := p_payload -> 'parts';
    if jsonb_typeof(v) <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    for e in select * from jsonb_each(v) loop
      if e.key <> all (c_parts) or jsonb_typeof(e.value) <> 'boolean' then raise exception '%', c_check using errcode = 'P0001'; end if;
      s.parts_on := array_remove(s.parts_on, e.key);
      if e.value::boolean then s.parts_on := s.parts_on || e.key; end if;
    end loop;
  end if;
  foreach k in array s.parts_on loop
    if s.dpia -> k ->> 'on' is null then
      raise exception 'Record the date of your DPIA first. This part stays off without it.' using errcode = 'P0001';
    end if;
  end loop;

  if p_payload ? 'job_page' then
    v := p_payload -> 'job_page';
    if jsonb_typeof(v) <> 'object' or jsonb_typeof(v -> 'on') is distinct from 'boolean'
       or jsonb_typeof(coalesce(v -> 'text', '""')) <> 'string' or char_length(coalesce(v ->> 'text', '')) > 2000
       or jsonb_typeof(coalesce(v -> 'questions', '[]')) <> 'array' or jsonb_typeof(coalesce(v -> 'pictures', '[]')) <> 'array' then
      raise exception '%', c_check using errcode = 'P0001';
    end if;
    if jsonb_array_length(coalesce(v -> 'questions', '[]')) > 5 or exists (
         select 1 from jsonb_array_elements(coalesce(v -> 'questions', '[]')) q
         where jsonb_typeof(q) <> 'string' or char_length(btrim(q #>> '{}')) not between 3 and 200) then
      raise exception 'Up to 5 questions of your own, 3 to 200 characters each.' using errcode = 'P0001';
    end if;
    -- pictures: only files of this business with a made-up name; the store for them comes with the job page
    if jsonb_array_length(coalesce(v -> 'pictures', '[]')) > 6 or exists (
         select 1 from jsonb_array_elements(coalesce(v -> 'pictures', '[]')) q
         where jsonb_typeof(q) <> 'string' or q #>> '{}' !~ ('^' || p_org || '/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$')) then
      raise exception '%', c_check using errcode = 'P0001';
    end if;
    if (v ->> 'on')::boolean and not ('applicants' = any (s.parts_on)) then
      raise exception 'Switch on applicants first, with the date of your DPIA. The job page needs it.' using errcode = 'P0001';
    end if;
    s.job_page := jsonb_build_object('on', v -> 'on', 'text', btrim(coalesce(v ->> 'text', '')), 'pictures', coalesce(v -> 'pictures', '[]'),
      'questions', (select coalesce(jsonb_agg(btrim(q) order by i), '[]') from jsonb_array_elements_text(coalesce(v -> 'questions', '[]')) with ordinality x(q, i)));
  elsif (s.job_page ->> 'on')::boolean and not ('applicants' = any (s.parts_on)) then
    s.job_page := s.job_page || '{"on": false}';
  end if;

  if p_payload ? 'key_figures' then
    v := p_payload -> 'key_figures';
    if jsonb_typeof(v) <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    s.key_figures := '{}';
    for e in select * from jsonb_each(v) loop
      if jsonb_typeof(e.value) <> 'array' or exists (select 1 from jsonb_array_elements(e.value) f where f #>> '{}' <> all (c_figures))
         or not exists (select 1 from public.job_positions j where j.id = private.try_uuid(e.key) and j.organisation_id = p_org) then
        raise exception '%', c_check using errcode = 'P0001';
      end if;
      if jsonb_array_length(e.value) > 0 then
        s.key_figures := s.key_figures || jsonb_build_object(e.key, (select jsonb_agg(distinct f) from jsonb_array_elements(e.value) f));
      end if;
    end loop;
  end if;

  if p_payload ? 'help_lines' then
    v := p_payload -> 'help_lines';
    if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 10 or exists (select 1 from jsonb_array_elements(v) x where jsonb_typeof(x) <> 'object') then
      raise exception '%', c_check using errcode = 'P0001';
    end if;
    if exists (select 1 from jsonb_array_elements(v) x
               where char_length(btrim(coalesce(x ->> 'name', ''))) not between 2 and 80
                  or coalesce(btrim(x ->> 'phone'), '') = '' and coalesce(btrim(x ->> 'web'), '') = ''
                  or coalesce(btrim(x ->> 'phone'), '') !~ '^[0-9+() ]{0,30}$'
                  or coalesce(btrim(x ->> 'web'), '') !~ '^(https://[^[:space:]<>"]+)?$'
                  or char_length(coalesce(x ->> 'web', '')) > 300) then
      raise exception 'Each help line needs a name, and a phone number or a web address that starts with https://' using errcode = 'P0001';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('name', btrim(x ->> 'name'), 'phone', coalesce(btrim(x ->> 'phone'), ''), 'web', coalesce(btrim(x ->> 'web'), '')) order by i), '[]')
      into s.help_lines from jsonb_array_elements(v) with ordinality y(x, i);
  end if;

  if p_payload ? 'retention' then
    v := p_payload -> 'retention';
    if jsonb_typeof(v) <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    for e in select * from jsonb_each(v) loop
      select * into r from private.hr_retention_kinds x where x.kind = e.key;
      if not found or jsonb_typeof(e.value) <> 'number' or e.value #>> '{}' !~ '^[0-9]{1,3}$' then raise exception '%', c_check using errcode = 'P0001'; end if;
      n := (e.value #>> '{}')::integer;
      if n < r.min_months then
        raise exception '% can''t be kept for less than %.%', r.name, private.hr_months_words(r.min_months),
          case when r.law_line is null then '' else ' This follows ' || r.law_line || '.' end using errcode = 'P0001';
      elsif n > r.max_months then
        raise exception '% can''t be kept for longer than %.', r.name, private.hr_months_words(r.max_months) using errcode = 'P0001';
      end if;
      insert into private.hr_retention (organisation_id, kind, months) values (p_org, e.key, n)
      on conflict (organisation_id, kind) do update set months = excluded.months;
    end loop;
  end if;

  s.version := o.version + 1; s.updated_by := v_uid; s.updated_at := now();
  update private.hr_settings x set
    version = s.version, report_readers = s.report_readers, outside_name = s.outside_name, outside_phone = s.outside_phone,
    reports_without_name = s.reports_without_name, dpia = s.dpia, parts_on = s.parts_on, vacancy_approval = s.vacancy_approval,
    job_page = s.job_page, pay_second_person = s.pay_second_person, tips_by = s.tips_by, tips_way = s.tips_way,
    one_to_one_every_weeks = s.one_to_one_every_weeks, share_one_to_ones = s.share_one_to_ones, service_reminder = s.service_reminder, service_reminder_days = s.service_reminder_days,
    key_figures = s.key_figures, thanks_seen_by = s.thanks_seen_by, survey_min_answers = s.survey_min_answers,
    survey_written = s.survey_written, help_lines = s.help_lines, updated_by = s.updated_by, updated_at = s.updated_at
  where x.organisation_id = p_org;
  if o.vacancy_approval and not s.vacancy_approval then
    perform private.notify(p_org, x.u, 'hr.approval_off', 'An approval step was switched off', 'Open HR set-up to see it. If you did not expect this, ask who changed it.', '/staff/hr-setup')
    from private.members_with_permission(p_org, 'hr.approve') x(u);
  end if;
  -- which choices, never what they were set to
  perform private.hr_log(p_org, null, 'save_setup', jsonb_build_object('changed', (select jsonb_agg(x order by x) from jsonb_object_keys(p_payload) x)));
  return jsonb_build_object('version', s.version);
end;
$function$;
