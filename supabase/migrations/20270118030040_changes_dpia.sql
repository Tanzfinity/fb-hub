-- Taventra Hub · "Changes" in the HR plan is locked until the business records its own DPIA (owner decision of 30/12/2026).
-- The same way as Cases: a date and a switch in HR set-up. While it is off nobody can start a plan; plans that exist stay readable
-- for the people listed on them. The answer is the same for everybody who may handle cases, so it tells nobody that they are in one.
-- Roll back: docs/rollback/2027-01-18-owner-decisions.sql

alter table private.hr_settings drop constraint hr_settings_parts_on_check,
  add constraint hr_settings_parts_on_check check (parts_on <@ '{cases,accidents,surveys,applicants,changes}'::text[]);

create function public.hr_changes_on(p_org uuid) returns boolean
language plpgsql stable security definer set search_path = ''
as $function$
begin
  if p_org is null or not private.hr_can(p_org, 'hr.cases') then raise exception 'You cannot see this.' using errcode = '42501'; end if;
  return private.hr_part_on(p_org, 'changes');
end;
$function$;
revoke all on function public.hr_changes_on(uuid) from public, anon;
grant execute on function public.hr_changes_on(uuid) to authenticated;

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
      'parts', (select jsonb_object_agg(x, x = any (s.parts_on)) from unnest('{cases,accidents,surveys,applicants,changes}'::text[]) x),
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

CREATE OR REPLACE FUNCTION public.hr_save_setup(p_org uuid, p_seen integer, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c_allowed constant text[] := '{report_readers,outside_name,outside_phone,reports_without_name,dpia,parts,vacancy_approval,job_page,pay_second_person,tips_by,tips_way,one_to_one_every_weeks,share_one_to_ones,service_reminder,service_reminder_days,key_figures,thanks_seen_by,survey_min_answers,survey_written,help_lines,retention}';
  c_parts constant text[] := '{cases,accidents,surveys,applicants,changes}';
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

CREATE OR REPLACE FUNCTION public.hr_changes_open(p_org uuid, p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c private.hr_changes; v_loc uuid;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.cases') then
    raise exception 'You cannot start a plan.' using errcode = '42501';
  end if;
  -- the same words for everybody who may handle cases: they say nothing about a plan or a person
  if not private.hr_part_on(p_org, 'changes') then
    raise exception 'Changes are not set up yet. See HR set-up.' using errcode = 'P0001';
  end if;
  c := private.hr_changes_fields(c, p_payload, '{kind,title,location_id}');
  if nullif(p_payload ->> 'location_id', '') is not null then
    select l.id into v_loc from public.locations l where l.id = private.try_uuid(p_payload ->> 'location_id') and l.organisation_id = p_org;
    if v_loc is null then raise exception 'Choose one of your own properties.' using errcode = 'P0001'; end if;
  end if;
  if (select auth.uid()) not in (select private.hr_case_able(p_org, v_loc)) then
    raise exception 'Choose one of your own properties.' using errcode = 'P0001';
  end if;
  insert into private.hr_changes (organisation_id, location_id, kind, title, opened_on)
  values (p_org, v_loc, c.kind, c.title, private.org_today(p_org)) returning * into c;
  insert into private.hr_changes_handlers (change_id, organisation_id, user_id, name, added_on)
  values (c.id, p_org, (select auth.uid()), private.hr_case_name((select auth.uid())), c.opened_on);
  insert into private.hr_changes_steps (change_id, organisation_id, position, key)
  select c.id, p_org, x.i, x.k
  from unnest(case when c.kind = 'redundancy' then '{reasons,solicitor,representatives,rps,meetings}'::text[] else '{reasons,solicitor,meetings}'::text[] end) with ordinality x(k, i);
  perform private.hr_changes_write_log(c, 'created');
  return c.id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.demo_hr(p_org uuid, p_login uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o constant uuid := p_org;
  a uuid; b uuid; v_hr uuid; v_hr2 uuid; m_hr uuid; m_hr2 uuid; m_login uuid;
  -- name -> membership, name -> user, position -> id
  mem jsonb; usr jsonb; pos jsonb;
  v_today constant date := private.org_today(p_org);
  m1 constant date := date_trunc('month', v_today)::date;
  m0 constant date := (m1 - interval '1 month')::date;
  v uuid; w uuid; j jsonb; r record; n int; v_pence bigint; v_split bigint[]; v_ver int; v_wage int; v_contract jsonb; ans jsonb; v_dep uuid;
  hr_claims text; login_claims text;
begin
  if not exists (select 1 from public.organisations g where g.id = o and g.is_demo) then raise exception 'Only for the demo'; end if;
  select l.id into strict a from public.locations l where l.organisation_id = o and l.name = 'Oakmere House';
  select l.id into strict b from public.locations l where l.organisation_id = o and l.name = 'Oakmere Brasserie';
  insert into public.organisation_modules (organisation_id, module_key) values (o, 'hr_pay') on conflict do nothing;

  -- 1. Two people in HR. Like the rest of the team they have no password.
  for r in select * from (values ('hr1', 'Harriet Cole', 'HR Manager', date '2023-03-06'), ('hr2', 'Marcus Bell', 'HR Assistant', date '2024-09-02')) x(code, name, title, since) loop
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', r.code || '@team.oakmere-demo.test', now(), '{"provider":"email","providers":["email"]}',
      jsonb_build_object('full_name', r.name), now(), now()) returning id into v;
    insert into public.profiles (id, full_name) values (v, r.name) on conflict (id) do update set full_name = excluded.full_name;
    insert into public.memberships (organisation_id, user_id, role_id, starts_on) select o, v, q.id, r.since from public.roles q where q.organisation_id = o and q.key = 'hr_payroll' returning id into w;
    insert into public.employee_assignments (organisation_id, membership_id, location_id, job_title, is_primary) values (o, w, a, r.title, true);
    if r.code = 'hr1' then v_hr := v; m_hr := w; else v_hr2 := v; m_hr2 := w; end if;
  end loop;
  hr_claims := json_build_object('sub', v_hr, 'role', 'authenticated', 'aal', 'aal2')::text;
  login_claims := json_build_object('sub', p_login, 'role', 'authenticated', 'aal', 'aal2')::text;
  select jsonb_object_agg(p.full_name, m.id), jsonb_object_agg(p.full_name, m.user_id) into mem, usr
  from public.memberships m join public.profiles p on p.id = m.user_id where m.organisation_id = o and m.deleted_at is null;
  select m.id into strict m_login from public.memberships m where m.organisation_id = o and m.user_id = p_login;
  select jsonb_object_agg(q.name, q.id) into pos from public.job_positions q where q.organisation_id = o and q.archived_at is null;

  -- 2. HR set-up
  perform set_config('request.jwt.claims', hr_claims, true);
  perform public.hr_save_setup(o, (public.hr_setup(o) ->> 'version')::int, jsonb_build_object(
    'report_readers', jsonb_build_array(m_hr, m_hr2), 'outside_name', 'Example adviser (made up)', 'outside_phone', '01632 960145',
    'dpia', jsonb_build_object('cases', v_today - 60, 'accidents', v_today - 60, 'surveys', v_today - 60, 'applicants', v_today - 60, 'changes', v_today - 60),
    'parts', '{"cases": true, "accidents": true, "surveys": true, "applicants": true, "changes": true}'::jsonb,
    'tips_by', 'we', 'tips_way', 'hours', 'one_to_one_every_weeks', 6,
    'help_lines', '[{"name": "Example staff helpline (made up)", "phone": "01632 960177", "web": ""}]'::jsonb,
    'key_figures', jsonb_build_object(pos ->> 'Waitress', '["checks_on_time", "procedures_read", "certificates_in_date"]'::jsonb, pos ->> 'Waiter', '["checks_on_time", "procedures_read", "certificates_in_date"]'::jsonb)));
  perform public.hr_save_listening(o, '{"thanks": true, "activities": true, "well_being": true, "ask_hr": true}');
  perform public.hr_save_union_details(o, 0, 'Oakmere House Hotel & Brasserie (example)', '[]', '[]');

  -- 3. Letters: two to sign (one for the shared sign-in, so that a visitor sees how it looks), one signed
  v_contract := jsonb_build_object('title', 'Contract of employment (example)', 'employer', 'Oakmere House Hotel & Brasserie (example)', 'employer_address', '1 Example Lane, Oakmere',
    'items', jsonb_build_array(
      jsonb_build_object('key', 'job', 'label', 'Job', 'value', 'Operations Director'), jsonb_build_object('key', 'first_day', 'label', 'First day', 'value', to_char(v_today - 1460, 'DD/MM/YYYY')),
      jsonb_build_object('key', 'earlier_job', 'label', 'Earlier job that counts', 'value', 'None'), jsonb_build_object('key', 'pay', 'label', 'Pay', 'value', '£52,000 a year, paid each month'),
      jsonb_build_object('key', 'hours', 'label', 'Hours and days', 'value', '40 hours a week, five days out of seven'), jsonb_build_object('key', 'holiday', 'label', 'Holiday', 'value', '28 days a year, public holidays included'),
      jsonb_build_object('key', 'place', 'label', 'Place of work', 'value', 'Oakmere House and Oakmere Brasserie'), jsonb_build_object('key', 'length', 'label', 'How long the job lasts', 'value', 'Permanent'),
      jsonb_build_object('key', 'probation', 'label', 'Probation', 'value', 'None'), jsonb_build_object('key', 'benefits', 'label', 'Benefits', 'value', 'Meals on shift')),
    'sections', '[{"heading": "About this letter", "text": "This is an example letter in a made-up business. Signing it means nothing."}]'::jsonb);
  v := public.hr_save_letter(null, m_login, 'contract', v_contract, null);
  perform public.hr_send_letter(v, public.hr_letter(v) ->> 'fingerprint');
  v := public.hr_save_letter(null, (mem ->> 'Zara Robinson')::uuid, 'change', jsonb_build_object('title', 'Change to your hours', 'employer', 'Oakmere House Hotel & Brasserie (example)',
    'sections', jsonb_build_array(jsonb_build_object('heading', 'What changes', 'text', 'From ' || to_char(m1 + interval '2 months', 'DD/MM/YYYY') || ' you work 35 hours a week instead of 40, as you asked. Everything else stays the same.'))), null);
  perform public.hr_send_letter(v, public.hr_letter(v) ->> 'fingerprint');
  v := public.hr_save_letter(null, (mem ->> 'George Lewis')::uuid, 'other', jsonb_build_object('title', 'Your new locker and uniform', 'employer', 'Oakmere House Hotel & Brasserie (example)',
    'sections', '[{"heading": "", "text": "You have locker 14 and two sets of uniform. Please hand them back when you leave."}]'::jsonb), null);
  j := public.hr_send_letter(v, public.hr_letter(v) ->> 'fingerprint');
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'George Lewis', 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, true);
  perform public.hr_sign_letter(v, public.hr_my_letter(v) ->> 'fingerprint', 'George Lewis');

  -- 4. Goals, a talk, feedback and what somebody would like to be
  perform set_config('request.jwt.claims', login_claims, true);
  w := public.hr_add_goal(o, 'business', null, null, null, 'Guests rate us 4.6 or better', (v_today + interval '6 months')::date);
  perform public.hr_update_goal(w, 'on_the_way', null, null);
  perform public.hr_add_goal(o, 'person', m_login, null, null, 'Visit both properties every week', v_today + 90);
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Hannah Nowak', 'role', 'authenticated', 'aal', 'aal2')::text, true);
  select d.id into strict v_dep from public.departments d where d.organisation_id = o and d.location_id = a and d.name = 'Restaurant';
  perform public.hr_add_goal(o, 'team', null, a, v_dep, 'Offer dessert at every table', v_today + 60, w);
  v := public.hr_add_goal(o, 'person', (mem ->> 'Zara Robinson')::uuid, null, null, 'Run a section on a Saturday', v_today + 45, w);
  perform public.hr_update_goal(v, 'on_the_way', null, 'Two good Fridays already.');
  perform public.hr_add_goal(o, 'person', (mem ->> 'Zara Robinson')::uuid, null, null, 'Learn the new wine list', v_today + 30);
  w := public.hr_write_up((mem ->> 'Zara Robinson')::uuid, null, 'one_to_one', v_today - 20, 'We talked about running a section alone. Next step: one Friday with Ryan beside you.');
  perform public.hr_say_feedback((mem ->> 'Zara Robinson')::uuid, 'Table 12 asked for you by name. Well done.');
  perform public.hr_plan_meeting((mem ->> 'Zara Robinson')::uuid, 'one_to_one', (v_today + 8 + time '15:00') at time zone 'Europe/London');
  perform public.hr_add_step((mem ->> 'Zara Robinson')::uuid, 'Two shifts beside the Assistant Restaurant Manager', v_today + 40, null);
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Zara Robinson', 'role', 'authenticated')::text, true);
  perform public.hr_meeting_say(w, 'I would like to learn the wine list too.');
  perform public.hr_save_wish((mem ->> 'Zara Robinson')::uuid, (pos ->> 'Assistant Restaurant Manager')::uuid);

  -- 5. A career path, and who could take over
  perform set_config('request.jwt.claims', login_claims, true);
  perform public.hr_save_position(o, (pos ->> 'Waitress')::uuid, '{}', array[(pos ->> 'Assistant Restaurant Manager')::uuid]);
  perform public.hr_save_position(o, (pos ->> 'Assistant Restaurant Manager')::uuid, '{}', array[(pos ->> 'Restaurant Manager')::uuid]);
  perform set_config('request.jwt.claims', hr_claims, true);
  perform public.hr_save_successor(o, null, (pos ->> 'Restaurant Manager')::uuid, a, (mem ->> 'Ryan Murphy')::uuid, 'Ready in about a year. Has covered two weeks already.');

  -- 6. Pay: rates, bands, payroll numbers and bonuses. Amounts sit above the adult minimum wage of the day.
  select x.adult_pence into strict v_wage from private.minimum_wage_on(null, false, null, v_today + 120) x;
  n := 0;
  for r in select m.id, s.job_title, s.employment_type, m.user_id from public.memberships m join public.staff_profiles s on s.membership_id = m.id
           where m.organisation_id = o and m.status in ('active', 'suspended') and m.deleted_at is null and m.id not in (m_hr, m_login) order by m.status = 'suspended', m.starts_on, m.id loop
    n := n + 1;
    perform public.hr_save_personal(r.id, jsonb_build_object('payroll_id', 'OAK' || lpad(n::text, 3, '0')), null);
    if r.job_title ~ '(Manager|Head Chef|Head Housekeeper)$' and r.job_title !~ '^Assistant' then perform public.pay_set_rate(r.id, 'salary', 3200000 + (n % 5) * 50000, m0, null);
    else perform public.pay_set_rate(r.id, 'hourly', v_wage + 15 + (n % 6) * 12 + case when r.job_title ~ '(Sous|Partie|Supervisor|Head|Assistant)' then 150 else 0 end, m0, null); end if;
  end loop;
  perform public.pay_save_band(o, (pos ->> x.name)::uuid, null, 'hourly', v_wage + x.lo, v_wage + x.hi, m0) from (values ('Room Attendant', 10, 90), ('Waiter', 10, 90), ('Waitress', 10, 90), ('Chef de Partie', 120, 260)) x(name, lo, hi);
  v := public.pay_ask((mem ->> 'Kieran Turner')::uuid, 'bonus', 15000, v_today, 'Covered two nights on reception at short notice');
  perform public.pay_ask((mem ->> 'Grace Thompson')::uuid, 'bonus', 20000, v_today, 'Trained two new chefs');
  perform public.pay_ask((mem ->> 'Adam Baker')::uuid, 'bonus', 25000, v_today, 'Ran the linen count for a month');
  perform set_config('request.jwt.claims', login_claims, true);
  perform public.pay_decide(v, (select q.version from private.pay_requests q where q.id = v), 'approve', null);

  -- 7. Last month's tips of the Brasserie: the same total as its daily closes in Finance
  perform set_config('request.jwt.claims', hr_claims, true);
  perform public.pay_save_tip_policy(o, 'How we share tips (example)', null, v_today - 120, v_today - 100, 'Most people wanted the hours to decide. Kitchen and front of house share together.', v_today - 90, v_today + 900);
  select coalesce(nullif(sum(q.pence), 0), 328000) into v_pence from private.fin_day_other q where q.organisation_id = o and q.location_id = b and q.kind = 'tips' and q.day >= m0 and q.day < m1;
  v := public.pay_tips_start(o, b, m0, v_pence);
  select jsonb_agg(jsonb_build_object('membership_id', x.id, 'minutes', x.minutes, 'pence', 0) order by x.id), private.tip_split(v_pence, array_agg(x.minutes::bigint order by x.id)) into strict j, v_split
  from (select m.id, case coalesce(s.employment_type, '') when 'full_time' then 9600 when 'part_time' then 5400 else 2700 end + (row_number() over (order by m.id))::int * 60 as minutes
        from public.memberships m join public.employee_assignments e on e.membership_id = m.id and e.location_id = b left join public.staff_profiles s on s.membership_id = m.id join public.roles q on q.id = m.role_id
        where m.organisation_id = o and m.status = 'active' and q.key <> 'general_manager' and m.id not in (select t.membership_id from private.tip_people(o, b, m0) t)) x;
  select jsonb_agg(x.e || jsonb_build_object('pence', v_split[x.i::int]) order by x.i) into strict j from jsonb_array_elements(j) with ordinality x(e, i);
  perform public.pay_tips_save(v, (select t.version from private.tip_periods t where t.id = v), jsonb_build_object('pence', v_pence::text, 'paid_how', 'payroll', 'reason', 'Example hours, typed in from the paper rota',
    'basis', (select private.tip_basis(t) from private.tip_periods t where t.id = v), 'shares', j), true);

  -- 8. Benefits
  for r in select * from (values ('pension', 'Workplace pension', 'Example Pensions (made up)', 'The pension provider and payroll decide who must join.', 'Everybody'),
      ('meals', 'Meals on shift', null, 'One hot meal on every shift of six hours or more.', 'Everybody'), ('discount', 'Half price at the Brasserie', null, 'For you and one guest, Monday to Thursday.', 'After three months')) x(kind, name, provider, about, who) loop
    v := public.hr_save_benefit(o, null, null, jsonb_build_object('kind', r.kind, 'name', r.name, 'provider', r.provider, 'about', r.about, 'who_for', r.who));
    for w in select q.id from public.memberships q where q.id in (m_login, (mem ->> 'Zara Robinson')::uuid, (mem ->> 'George Lewis')::uuid, (mem ->> 'Adam Baker')::uuid, (mem ->> 'Kieran Turner')::uuid) loop
      perform public.hr_set_benefit_member(v, w, jsonb_build_object('state', case when r.kind = 'discount' and w <> m_login then 'offered' else 'joined' end, 'on_date', v_today - 200));
    end loop;
  end loop;

  -- 9. Surveys: one that is finished, with 12 answers, and one that is open
  v := gen_random_uuid();
  perform public.hr_send_survey(o, jsonb_build_object('title', 'How is work going?', 'ends_on', v_today + 14, 'questions',
    '[{"text": "I know what is expected of me", "kind": "choice"}, {"text": "My rota comes early enough", "kind": "choice"}, {"text": "I can speak to my manager", "kind": "choice"}]'::jsonb), v);
  n := 0;
  for r in select m.user_id from private.hr_survey_people(o, null, null) p join public.memberships m on m.id = p.membership_id order by m.id limit 12 loop
    n := n + 1;
    ans := jsonb_build_array(3 + n % 2, 2 + n % 3, 4 - n % 2);
    perform set_config('request.jwt.claims', json_build_object('sub', r.user_id, 'role', 'authenticated')::text, true);
    perform public.hr_survey_answer(v, ans);
  end loop;
  update private.hr_surveys s set sent_on = v_today - 44, ends_on = v_today - 30 where s.id = v;
  perform private.hr_survey_finish(v);
  delete from public.notifications q where q.organisation_id = o and q.kind = 'hr.survey';
  perform set_config('request.jwt.claims', hr_claims, true);
  perform public.hr_send_survey(o, jsonb_build_object('title', 'Staff meals', 'location_id', a, 'ends_on', v_today + 14, 'questions',
    '[{"text": "I like the staff meals", "kind": "choice"}, {"text": "There is enough time to eat", "kind": "choice"}]'::jsonb), gen_random_uuid());

  -- 10. Thank-yous, activities and Ask HR
  perform public.hr_post_activity(o, jsonb_build_object('title', 'Staff quiz night', 'on', v_today + 12, 'at', '20:00', 'place', 'Oakmere House bar', 'details', 'Teams of four. Friends welcome.', 'location_id', null), gen_random_uuid());
  perform public.hr_post_activity(o, jsonb_build_object('title', 'Walk by the river', 'on', v_today + 25, 'at', '10:30', 'place', 'Meet at the staff door', 'details', 'About two hours, easy path.', 'location_id', null), gen_random_uuid());
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Ryan Murphy', 'role', 'authenticated')::text, true);
  perform public.hr_send_thanks(o, (mem ->> 'Zara Robinson')::uuid, 'Thank you for staying late on Saturday.', gen_random_uuid());
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Amelia Roberts', 'role', 'authenticated')::text, true);
  perform public.hr_send_thanks(o, m_login, 'Thank you for your help with the Christmas menus.', gen_random_uuid());
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Zara Robinson', 'role', 'authenticated')::text, true);
  v := gen_random_uuid();
  perform public.hr_ask(o, 'How many days of holiday can I take over into next year?', v);
  perform set_config('request.jwt.claims', hr_claims, true);
  perform public.hr_question_say(v, 'It is in your contract, under Holiday. Shall we look at it together on Thursday?');
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'George Lewis', 'role', 'authenticated')::text, true);
  perform public.hr_ask(o, 'Where do I send my new address?', gen_random_uuid());

  -- 11. An accident, and one case. The case is about somebody who is not on the team, and only the two people in HR can open it.
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Ruby Bennett', 'role', 'authenticated')::text, true);
  v := public.hr_report_accident(o, jsonb_build_object('location_id', a, 'severity', 'medium', 'make_safe', 'The floor by the linen lift was wet. It is dry and a sign is up.'),
    jsonb_build_object('happened_on', v_today - 9, 'happened_at', '10:15', 'place', 'Second floor, by the linen lift', 'what_happened', 'Slipped on a wet floor (example).', 'at_work', true,
      'person', jsonb_build_object('user_id', usr ->> 'Adam Baker'), 'person_job', 'Room Attendant', 'injury', 'Bruised wrist', 'injury_kinds', '[]'::jsonb, 'to_hospital', false, 'first_aid', 'Cold pack'));
  perform set_config('request.jwt.claims', hr_claims, true);
  v := public.hr_case_open(o, jsonb_build_object('kind', 'grievance', 'location_id', a, 'about', '[{"name": "Jonah Pike"}]'::jsonb, 'raised_by', '{"name": "Mina Croft"}'::jsonb));
  perform public.hr_case_add_handler(v, v_hr2, 'helps');
  perform public.hr_case_add_note(v, 'Example case with made-up people. Mina says the late shifts were not shared fairly in the summer.');

  -- 12. Hiring: three vacancies (one waits for approval) and 14 applicants
  for r in select * from (values (1, 'Hannah Nowak', 'Waiter', 'Restaurant', 2, '30 hours a week', 'replaces', 'Look after a section, take orders and make guests feel at home.'),
      (2, 'Lewis Davies', 'Room Attendant', 'Housekeeping', 1, '24 hours a week', 'new', 'Clean and prepare bedrooms, and report what needs repair.'),
      (3, 'Jack Fraser', 'Chef de Partie', 'Kitchen', 1, '40 hours a week', 'new', 'Run the larder section.')) x(n, asks, job, dep, places, hours, why, about) loop
    perform set_config('request.jwt.claims', json_build_object('sub', usr ->> r.asks, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    v := public.hr_ask_vacancy(o, null, null, jsonb_build_object('position_id', pos ->> r.job, 'location_id', a, 'department_id', (select d.id from public.departments d where d.organisation_id = o and d.location_id = a and d.name = r.dep),
      'places', r.places, 'hours', r.hours, 'pay_from_pence', v_wage + 15, 'pay_to_pence', v_wage + 90, 'pay_per', 'hour', 'show_pay', true, 'about', r.about, 'why', r.why, 'note', 'Example vacancy', 'on_page', false,
      'score_questions', '["Has done similar work", "Works well with others"]'::jsonb));
    if r.n < 3 then
      perform set_config('request.jwt.claims', login_claims, true);
      perform public.hr_decide_vacancy(v, (select x.version from private.hr_vacancies x where x.id = v), true, null);
      update private.hr_vacancies x set opened_on = v_today - 24 where x.id = v;
      pos := pos || jsonb_build_object('vacancy ' || r.n, v);
    end if;
  end loop;
  for r in select x.*, row_number() over () as i from (values (1, 'Sam Ashby', 'job_board', 'interview'), (1, 'Nia Forrest', 'told_by_staff', 'offer'), (1, 'Luca Marsh', 'walked_in', 'shortlist'), (1, 'Tess Holloway', 'college', 'shortlist'),
      (1, 'Omar Quill', 'job_board', 'new'), (1, 'Ivy Penrose', 'job_board', 'new'), (1, 'Finn Barlow', 'agency', 'new'), (1, 'Rosa Linden', 'job_board', 'not_this_time'), (1, 'Kit Thornbury', 'other', 'withdrew'),
      (2, 'Maja Winslow', 'told_by_staff', 'interview'), (2, 'Theo Garrick', 'job_board', 'shortlist'), (2, 'Anya Beckett', 'job_board', 'new'), (2, 'Joel Farrow', 'walked_in', 'new'), (2, 'Edie Marlow', 'college', 'not_this_time')) x(vac, name, source, stage) loop
    perform set_config('request.jwt.claims', json_build_object('sub', usr ->> case r.vac when 1 then 'Hannah Nowak' else 'Lewis Davies' end, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    v := public.hr_add_applicant((pos ->> ('vacancy ' || r.vac))::uuid, jsonb_build_object('name', r.name, 'email', lower(replace(r.name, ' ', '.')) || '@applicant.example', 'phone', '01632 9602' || lpad(r.i::text, 2, '0'), 'source', r.source));
    if r.stage in ('interview', 'offer') then
      w := public.hr_save_interview(v, null, null, jsonb_build_object('on_date', v_today + case r.stage when 'offer' then -3 else 4 end, 'at_time', '14:30', 'place', 'Oakmere House, front desk',
        'people', jsonb_build_array(mem ->> case r.vac when 1 then 'Hannah Nowak' else 'Lewis Davies' end, mem ->> 'Amelia Roberts')));
    end if;
    if r.stage = 'offer' then
      perform public.hr_give_scores(w, '["Has done similar work", "Works well with others"]', '[{"score": 4}, {"score": 5}]', null);
      perform public.hr_make_offer(v, (select x.version from private.hr_applicants x where x.id = v), v_wage + 40, 'hour', v_today + 21);
    elsif r.stage not in ('new', 'interview') then
      perform public.hr_move_applicant(v, (select x.version from private.hr_applicants x where x.id = v), r.stage, case r.stage when 'not_this_time' then 'Can''t work at weekends' end);
    end if;
    update private.hr_applicants x set applied_on = v_today - (22 - r.i::int) where x.id = v;
  end loop;
  perform set_config('request.jwt.claims', '', true);
end;
$function$;
