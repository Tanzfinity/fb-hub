-- Taventra Hub · HR set-up (plan docs/superpowers/plans/2026-12-29-hr-seven-pillars.md, task 1; owner's approval 29/12/2026).
--
--  * private.hr_settings: one row a business with every choice in the plan's table, also those of later stages.
--    No row means nothing chosen yet; private.hr_settings_of() gives the starting values.
--  * private.hr_part_on(business, part): the one question later stages ask before a part works. Cases, accidents,
--    surveys and applicants need their switch AND the date of the business's own DPIA (owner's decision 3).
--  * Reading needs hr.view and two-step sign-in. Changing it is for the whole business, so it also needs access to
--    all properties. Taking a second person's approval away needs hr.approve.
--  * private.hr_log_actions replaces the fixed list in hr_access_log's check: a later migration adds a row
--    instead of writing the whole list again.
-- Test: supabase/tests/hr_setup_test.sql. Rollback: docs/rollback/2027-01-17-hr-papers.sql.

-- The access log's list of actions becomes a table -----------------------------------------------------------------
create table private.hr_log_actions (action text primary key check (action ~ '^[a-z][a-z_]{2,39}$'));
alter table private.hr_log_actions enable row level security;
revoke all on private.hr_log_actions from public, anon, authenticated;
insert into private.hr_log_actions (action)
select distinct m[1] from pg_catalog.pg_constraint c,
  lateral regexp_matches(pg_catalog.pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m
where c.conrelid = 'private.hr_access_log'::regclass and c.conname = 'hr_access_log_action_check';
insert into private.hr_log_actions (action) select distinct action from private.hr_access_log on conflict do nothing;
insert into private.hr_log_actions (action) values ('save_setup'), ('hold_records'), ('release_hold') on conflict do nothing;
create index hr_access_log_action_idx on private.hr_access_log (action);
alter table private.hr_access_log add constraint hr_access_log_action_fkey foreign key (action) references private.hr_log_actions (action);
alter table private.hr_access_log drop constraint hr_access_log_action_check;

-- The choices --------------------------------------------------------------------------------------------------------
create table private.hr_settings (
  organisation_id uuid primary key references public.organisations (id) on delete cascade,
  version integer not null default 0,
  report_readers uuid[] not null default '{}',                    -- memberships; private.hr_report_readers() says who still counts
  outside_name text check (char_length(outside_name) between 2 and 80),
  outside_phone text check (outside_phone ~ '^[0-9+() ]{3,30}$'),
  reports_without_name boolean not null default true,
  dpia jsonb not null default '{}' check (jsonb_typeof(dpia) = 'object'),        -- {part: {on, by, recorded_at}}
  parts_on text[] not null default '{}' check (parts_on <@ '{cases,accidents,surveys,applicants}'::text[]),
  vacancy_approval boolean not null default true,
  job_page jsonb not null default '{"on": false, "text": "", "pictures": [], "questions": []}',
  pay_second_person boolean not null default false,
  tips_by text check (tips_by in ('we', 'tronc')),
  tips_way text check (tips_way in ('hours', 'equal', 'points')),
  one_to_one_every_weeks integer check (one_to_one_every_weeks between 1 and 52),
  service_reminder boolean not null default true,
  service_reminder_days integer not null default 30 check (service_reminder_days between 1 and 150),
  key_figures jsonb not null default '{}' check (jsonb_typeof(key_figures) = 'object'),   -- {position: [figure]}
  thanks_seen_by text not null default 'person' check (thanks_seen_by in ('person', 'team')),
  survey_min_answers integer not null default 5 check (survey_min_answers between 5 and 50),
  survey_written boolean not null default false,
  help_lines jsonb not null default '[]' check (jsonb_typeof(help_lines) = 'array'),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  check (tips_way is null or tips_by is not distinct from 'we'),   -- with an independent tronc the employer steers nothing
  check (num_nonnulls(outside_name, outside_phone) in (0, 2)),
  -- a part that is on has its DPIA date
  check (cardinality(parts_on) = 0 or dpia ?& parts_on)
);
create index hr_settings_updated_by_idx on private.hr_settings (updated_by);
alter table private.hr_settings enable row level security;
revoke all on private.hr_settings from public, anon, authenticated;
comment on table private.hr_settings is 'HR set-up, one row a business. Written only by hr_save_setup(); no row means the starting values of private.hr_settings_of().';

create function private.hr_settings_of(p_org uuid)
returns private.hr_settings
language plpgsql stable security definer set search_path = '' as $$
declare s private.hr_settings;
begin
  select * into s from private.hr_settings x where x.organisation_id = p_org;
  if not found then
    s.organisation_id := p_org; s.version := 0; s.report_readers := '{}'; s.reports_without_name := true; s.dpia := '{}';
    s.parts_on := '{}'; s.vacancy_approval := true; s.job_page := '{"on": false, "text": "", "pictures": [], "questions": []}';
    s.pay_second_person := false; s.service_reminder := true; s.service_reminder_days := 30; s.key_figures := '{}';
    s.thanks_seen_by := 'person'; s.survey_min_answers := 5; s.survey_written := false; s.help_lines := '[]';
  end if;
  return s;
end;
$$;

-- Who receives confidential reports: chosen, still here, and still allowed to handle cases.
create function private.hr_report_readers(p_org uuid)
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.id
  from public.memberships m
  join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = 'hr.cases'
  where m.organisation_id = p_org and m.status = 'active' and m.deleted_at is null
    and m.id = any ((private.hr_settings_of(p_org)).report_readers)
    and private.person_module_ok(p_org, m.user_id, 'hr_pay');
$$;

-- Parts: cases, accidents, surveys, applicants; and what follows from them: speak_up (cases, and two people to read),
-- nameless (Speak up without a name), job_page (applicants, and the page switched on).
create function private.hr_part_on(p_org uuid, p_part text)
returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  s private.hr_settings;
  v_base text := case p_part when 'speak_up' then 'cases' when 'nameless' then 'cases' when 'job_page' then 'applicants' else p_part end;
begin
  if p_org is null or not private.module_enabled(p_org, 'hr_pay') then return false; end if;
  s := private.hr_settings_of(p_org);
  if not coalesce(v_base = any (s.parts_on) and (s.dpia -> v_base ->> 'on') is not null, false) then return false; end if;
  return case p_part
    when 'speak_up' then (select count(*) from private.hr_report_readers(p_org)) >= 2
    when 'nameless' then s.reports_without_name and (select count(*) from private.hr_report_readers(p_org)) >= 2
    when 'job_page' then coalesce((s.job_page ->> 'on')::boolean, false)
    else true end;
end;
$$;

create function private.hr_months_words(p_months integer)
returns text
language sql immutable set search_path = '' as $$
  select case when p_months % 12 = 0 and p_months > 0 then (p_months / 12) || case when p_months = 12 then ' year' else ' years' end
              else p_months || case when p_months = 1 then ' month' else ' months' end end;
$$;

create function public.hr_setup(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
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
      'service_reminder', s.service_reminder, 'service_reminder_days', s.service_reminder_days,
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
$$;

-- Saves only what is sent: {choice: value}. p_seen is the version that was on the screen.
create function public.hr_save_setup(p_org uuid, p_seen integer, p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c_allowed constant text[] := '{report_readers,outside_name,outside_phone,reports_without_name,dpia,parts,vacancy_approval,job_page,pay_second_person,tips_by,tips_way,one_to_one_every_weeks,service_reminder,service_reminder_days,key_figures,thanks_seen_by,survey_min_answers,survey_written,help_lines,retention}';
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
  foreach k in array '{reports_without_name,vacancy_approval,pay_second_person,service_reminder,survey_written}'::text[] loop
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
  if p_payload ? 'service_reminder' then s.service_reminder := (p_payload ->> 'service_reminder')::boolean; end if;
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
    one_to_one_every_weeks = s.one_to_one_every_weeks, service_reminder = s.service_reminder, service_reminder_days = s.service_reminder_days,
    key_figures = s.key_figures, thanks_seen_by = s.thanks_seen_by, survey_min_answers = s.survey_min_answers,
    survey_written = s.survey_written, help_lines = s.help_lines, updated_by = s.updated_by, updated_at = s.updated_at
  where x.organisation_id = p_org;
  -- which choices, never what they were set to
  perform private.hr_log(p_org, null, 'save_setup', jsonb_build_object('changed', (select jsonb_agg(x order by x) from jsonb_object_keys(p_payload) x)));
  return jsonb_build_object('version', s.version);
end;
$$;

revoke all on function private.hr_settings_of(uuid), private.hr_report_readers(uuid), private.hr_part_on(uuid, text), private.hr_months_words(integer)
  from public, anon, authenticated;
revoke all on function public.hr_setup(uuid), public.hr_save_setup(uuid, integer, jsonb) from public, anon;
grant execute on function public.hr_setup(uuid), public.hr_save_setup(uuid, integer, jsonb) to authenticated;
