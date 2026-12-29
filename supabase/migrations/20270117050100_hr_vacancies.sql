-- Taventra Hub · Vacancies (plan "HR: the 7 pillars", task 15).
--
--  * private.hr_vacancies: asked for by hr.hire holders for their properties and departments, approved by an hr.approve holder who had
--    no part in it (authors). Whoever asked for "the whole property" runs the whole property.
--  * More places, more pay, or another job or place needs approval again, as long as the business wants approval (HR set-up).
--  * Everything here waits for the business's own DPIA for applicants: private.hr_part_on(business, 'applicants').
--  * private.hr_vacancy_for() is the one check: another business's vacancy, one out of reach and one that never was get the same
--    answer, "Not found." (P0002).
--  * Who is being replaced is for the people who hire. No public function reads it.
-- Test: supabase/tests/hr_vacancies_test.sql. Rollback: docs/rollback/2027-01-17-hr-hiring.sql.
create table private.hr_vacancies (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  version integer not null default 1,
  position_id uuid not null,
  location_id uuid not null,
  department_id uuid,
  places integer not null check (places between 1 and 50),
  hours text not null default '' check (char_length(hours) <= 200),
  pay_from_pence integer check (pay_from_pence between 1 and 50000000),
  pay_to_pence integer check (pay_to_pence between 1 and 50000000),
  pay_per text not null default 'hour' check (pay_per in ('hour', 'year')),
  show_pay boolean not null default false,
  about text not null default '' check (char_length(about) <= 4000),
  why text not null check (why in ('new', 'replaces')),
  replaces_id uuid,
  note text not null default '' check (char_length(note) <= 500),            -- for whoever approves
  score_questions text[] not null default '{}' check (cardinality(score_questions) <= 8),
  on_page boolean not null default true,
  state text not null default 'asked' check (state in ('asked', 'sent_back', 'open', 'filled', 'closed')),
  authors uuid[] not null default '{}',                    -- everybody who asked or changed what needs approval
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  decision_note text check (char_length(decision_note) <= 500),
  opened_on date,
  ended_on date,
  created_at timestamptz not null default now(),
  foreign key (position_id, organisation_id) references public.job_positions (id, organisation_id) on delete cascade,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id) on delete set null (department_id),
  foreign key (replaces_id, organisation_id) references public.memberships (id, organisation_id) on delete set null (replaces_id),
  unique (id, organisation_id),
  check (pay_to_pence is null or pay_from_pence is not null and pay_to_pence >= pay_from_pence),
  check (why = 'replaces' or replaces_id is null),
  check ((state in ('filled', 'closed')) = (ended_on is not null))
);
create index hr_vacancies_org_idx on private.hr_vacancies (organisation_id, state);
create index hr_vacancies_position_idx on private.hr_vacancies (position_id, organisation_id);
create index hr_vacancies_location_idx on private.hr_vacancies (location_id, organisation_id);
create index hr_vacancies_department_idx on private.hr_vacancies (department_id, organisation_id);
create index hr_vacancies_replaces_idx on private.hr_vacancies (replaces_id, organisation_id);
create index hr_vacancies_decided_by_idx on private.hr_vacancies (decided_by);
alter table private.hr_vacancies enable row level security;
revoke all on private.hr_vacancies from public, anon, authenticated, service_role;
insert into private.hr_log_actions (action) values ('save_vacancy'), ('decide_vacancy') on conflict do nothing;

-- One permission at one place. No department means the whole property, for people who run all of it.
create function private.hr_place_ok(p_org uuid, p_perm text, p_location uuid, p_department uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.hr_can(p_org, p_perm)
    and (select auth.uid()) in (select private.members_with_permission(p_org, p_perm, p_location))
    and case when p_department is null then private.manages_all_departments(p_org, p_location)
             else private.can_access_department(p_org, p_location, p_department) end, false);
$$;

-- The caller applied for this vacancy. The version with applicants comes with 20270117050400.
create function private.hr_applied_myself(p_vacancy uuid)
returns boolean
language sql stable security definer set search_path = '' as $$ select false; $$;

create function private.hr_vacancy_for(p_id uuid, p_perm text default 'hr.hire', p_lock boolean default false)
returns private.hr_vacancies
language plpgsql security definer set search_path = '' as $$
declare v private.hr_vacancies;
begin
  if p_lock then select * into v from private.hr_vacancies where id = p_id for update;
  else select * into v from private.hr_vacancies where id = p_id; end if;
  if v.id is null or not private.hr_part_on(v.organisation_id, 'applicants')
     or not private.hr_place_ok(v.organisation_id, p_perm, v.location_id, v.department_id) or private.hr_applied_myself(v.id) then
    raise exception 'Not found.' using errcode = 'P0002';
  end if;
  return v;
end;
$$;

create function private.hr_can_hire(p_org uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.hr_can(p_org, 'hr.hire') or private.hr_can(p_org, 'hr.approve'), false);
$$;

-- Who holds a permission at one place, for notices. The same rule as hr_place_ok, without the caller's sign-in.
create function private.hr_place_people(p_org uuid, p_perm text, p_location uuid, p_department uuid)
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select u from private.members_with_permission(p_org, p_perm, p_location) u
  where case when p_department is not null then private.person_can_access_department(p_org, u, p_location, p_department)
        else exists (select 1 from public.memberships m where m.organisation_id = p_org and m.user_id = u and m.status = 'active'
               and (exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key in ('locations.access_all', 'departments.access_all'))
                    or exists (select 1 from public.employee_assignments ea where ea.membership_id = m.id and ea.location_id = p_location and ea.department_id is null))) end;
$$;

create function private.hr_ask_approvers(v private.hr_vacancies)
returns void
language sql security definer set search_path = '' as $$
  select private.notify(v.organisation_id, u, 'hr.vacancy_asked', 'A vacancy waits for your answer', null, '/staff/hiring/vacancies')
  from private.hr_place_people(v.organisation_id, 'hr.approve', v.location_id, v.department_id) u
  where u <> all (v.authors);
$$;

-- Ask for a vacancy, or change one. {position_id, location_id, department_id, places, hours, pay_from_pence, pay_to_pence, pay_per, show_pay,
-- about, why, replaces_id, note, score_questions, on_page}: all of them, as the form has them.
create function public.hr_ask_vacancy(p_org uuid, p_id uuid, p_seen integer, p_payload jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  c_check constant text := 'Please check the details and try again.';
  c_keys constant text[] := '{position_id,location_id,department_id,places,hours,pay_from_pence,pay_to_pence,pay_per,show_pay,about,why,replaces_id,note,score_questions,on_page}';
  v_uid constant uuid := (select auth.uid());
  o private.hr_vacancies; v private.hr_vacancies;
  v_approval boolean; v_again boolean; v_hired integer;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.hire') then raise exception 'You cannot ask for vacancies.' using errcode = '42501'; end if;
  if not private.hr_part_on(p_org, 'applicants') then raise exception 'Hiring isn''t set up yet.' using errcode = 'P0001'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or pg_column_size(p_payload) > 40000
     or exists (select 1 from jsonb_object_keys(p_payload) k where k <> all (c_keys)) then raise exception '%', c_check using errcode = 'P0001'; end if;
  if p_id is not null then
    o := private.hr_vacancy_for(p_id, 'hr.hire', true);
    if o.organisation_id <> p_org then raise exception 'Not found.' using errcode = 'P0002'; end if;
    if p_seen is distinct from o.version then raise exception 'Somebody else changed this vacancy in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  end if;
  v := o;
  begin
    v.position_id := (p_payload ->> 'position_id')::uuid; v.location_id := (p_payload ->> 'location_id')::uuid;
    v.department_id := nullif(p_payload ->> 'department_id', '')::uuid; v.places := (p_payload ->> 'places')::integer;
    v.pay_from_pence := (p_payload ->> 'pay_from_pence')::integer; v.pay_to_pence := (p_payload ->> 'pay_to_pence')::integer;
    v.show_pay := coalesce((p_payload ->> 'show_pay')::boolean, false); v.on_page := coalesce((p_payload ->> 'on_page')::boolean, false);
    v.replaces_id := nullif(p_payload ->> 'replaces_id', '')::uuid;
    v.score_questions := array(select btrim(x) from jsonb_array_elements_text(coalesce(p_payload -> 'score_questions', '[]')) with ordinality y(x, i) where btrim(x) <> '' order by i);
  exception when others then raise exception '%', c_check using errcode = 'P0001';
  end;
  v.pay_per := coalesce(p_payload ->> 'pay_per', 'hour'); v.why := p_payload ->> 'why';
  v.hours := btrim(coalesce(p_payload ->> 'hours', '')); v.about := btrim(replace(coalesce(p_payload ->> 'about', ''), E'\r', '')); v.note := btrim(coalesce(p_payload ->> 'note', ''));
  if v.why is distinct from 'replaces' then v.replaces_id := null; end if;

  if v.location_id is null or not exists (select 1 from public.locations l where l.id = v.location_id and l.organisation_id = p_org and l.archived_at is null)
     or v.department_id is not null and not exists (select 1 from public.departments d where d.id = v.department_id and d.organisation_id = p_org and d.location_id = v.location_id and d.archived_at is null)
     or not private.hr_place_ok(p_org, 'hr.hire', v.location_id, v.department_id) then
    raise exception 'Choose a property and department that you run.' using errcode = 'P0001';
  end if;
  if v.position_id is null or v.position_id is distinct from o.position_id
     and not exists (select 1 from public.job_positions j where j.id = v.position_id and j.organisation_id = p_org and j.archived_at is null) then
    raise exception 'Choose the job.' using errcode = 'P0001'; end if;
  if v.places is null or v.places not between 1 and 50 then raise exception 'Give 1 to 50 places.' using errcode = 'P0001'; end if;
  if v.pay_per not in ('hour', 'year') or v.pay_from_pence not between 1 and 50000000 or v.pay_to_pence not between 1 and 50000000
     or v.pay_to_pence is not null and v.pay_from_pence is null or v.pay_to_pence < v.pay_from_pence then
    raise exception 'Check the pay: the second amount can''t be lower than the first.' using errcode = 'P0001'; end if;
  if v.why is null or v.why not in ('new', 'replaces') or char_length(v.hours) > 200 or char_length(v.about) > 4000 or char_length(v.note) > 500
     or v.replaces_id is not null and v.replaces_id is distinct from o.replaces_id
        and not exists (select 1 from public.memberships m where m.id = v.replaces_id and m.organisation_id = p_org and private.can_view_member(m.id, 'hr.hire')) then
    raise exception '%', c_check using errcode = 'P0001'; end if;
  if cardinality(v.score_questions) > 8 or exists (select 1 from unnest(v.score_questions) q where char_length(q) not between 3 and 200) then
    raise exception 'Up to 8 things to look for, 3 to 200 characters each.' using errcode = 'P0001'; end if;

  v_approval := (private.hr_settings_of(p_org)).vacancy_approval;
  if o.id is null then
    insert into private.hr_vacancies (organisation_id, position_id, location_id, department_id, places, hours, pay_from_pence, pay_to_pence, pay_per, show_pay, about, why,
      replaces_id, note, score_questions, on_page, state, authors, opened_on)
    values (p_org, v.position_id, v.location_id, v.department_id, v.places, v.hours, v.pay_from_pence, v.pay_to_pence, v.pay_per, v.show_pay, v.about, v.why,
      v.replaces_id, v.note, v.score_questions, v.on_page, case when v_approval then 'asked' else 'open' end, array[v_uid], case when v_approval then null else private.org_today(p_org) end)
    returning * into v;
  else
    v_hired := private.hr_vacancy_hired(o.id);
    if v.places < v_hired then raise exception 'People are hired for more places than that.' using errcode = 'P0001'; end if;
    v_again := o.state <> 'open' and not (o.state = 'filled' and v.places = o.places)
      or v.places > o.places or v.position_id <> o.position_id or v.location_id <> o.location_id or v.department_id is distinct from o.department_id
      or v.pay_per <> o.pay_per or coalesce(v.pay_to_pence, v.pay_from_pence, 0) > coalesce(o.pay_to_pence, o.pay_from_pence, 0)
      or v.pay_from_pence is null and o.pay_from_pence is not null;                     -- "no pay given" is not lower pay
    v.state := case when v_again and v_approval then 'asked' when v_hired >= v.places then 'filled' else 'open' end;
    update private.hr_vacancies x set version = o.version + 1, position_id = v.position_id, location_id = v.location_id, department_id = v.department_id, places = v.places, hours = v.hours,
      pay_from_pence = v.pay_from_pence, pay_to_pence = v.pay_to_pence, pay_per = v.pay_per, show_pay = v.show_pay, about = v.about, why = v.why, replaces_id = v.replaces_id, note = v.note,
      score_questions = v.score_questions, on_page = v.on_page, state = v.state,
      -- a new round of approval starts with whoever asks now; earlier authors of a request still waiting stay
      authors = case when v_again and o.state in ('asked', 'sent_back') then array(select distinct a from unnest(o.authors || v_uid) a) when v_again then array[v_uid] else o.authors end,
      decided_by = case when v.state = 'asked' then null else o.decided_by end, decided_at = case when v.state = 'asked' then null else o.decided_at end,
      decision_note = case when v.state = 'asked' then null else o.decision_note end,
      opened_on = case when v.state = 'open' then coalesce(o.opened_on, private.org_today(p_org)) else o.opened_on end,
      ended_on = case when v.state = 'filled' then coalesce(o.ended_on, private.org_today(p_org)) end
    where x.id = o.id returning * into v;
  end if;
  if v.state = 'asked' and (o.id is null or o.state <> 'asked') then perform private.hr_ask_approvers(v); end if;
  perform private.hr_log(p_org, null, 'save_vacancy', jsonb_build_object('record_id', v.id));
  return v.id;
end;
$$;

-- People hired for a vacancy. The version with applicants comes with 20270117050400.
create function private.hr_vacancy_hired(p_vacancy uuid)
returns integer
language sql stable security definer set search_path = '' as $$ select 0; $$;

create function public.hr_decide_vacancy(p_id uuid, p_seen integer, p_approve boolean, p_note text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare v private.hr_vacancies := private.hr_vacancy_for(p_id, 'hr.approve', true); v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_full boolean;
begin
  if v.state <> 'asked' then raise exception 'This vacancy was answered already.' using errcode = 'P0001'; end if;
  if p_seen is distinct from v.version then raise exception 'Somebody else changed this vacancy in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  if (select auth.uid()) = any (v.authors) then raise exception 'Somebody else has to approve a vacancy that you asked for.' using errcode = '42501'; end if;
  if p_approve is null or char_length(v_note) > 500 then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  if not p_approve and coalesce(char_length(v_note), 0) < 3 then raise exception 'Say in a few words what should change.' using errcode = 'P0001'; end if;
  v_full := private.hr_vacancy_hired(v.id) >= v.places;
  update private.hr_vacancies set version = version + 1, decided_by = (select auth.uid()), decided_at = now(), decision_note = v_note,
    state = case when not p_approve then 'sent_back' when v_full then 'filled' else 'open' end,
    opened_on = case when p_approve then coalesce(opened_on, private.org_today(organisation_id)) else opened_on end,
    ended_on = case when p_approve and v_full then private.org_today(organisation_id) end
  where id = v.id;
  perform private.hr_log(v.organisation_id, null, 'decide_vacancy', jsonb_build_object('record_id', v.id, 'approved', p_approve));
  perform private.notify(v.organisation_id, a, 'hr.vacancy_decided', case when p_approve then 'A vacancy you asked for is approved' else 'A vacancy you asked for was sent back' end, null, '/staff/hiring/vacancies')
  from unnest(v.authors) a;
end;
$$;

-- Close a vacancy (whoever hires there), or show and hide it on the job page.
create function public.hr_vacancy_switch(p_id uuid, p_seen integer, p_what text)
returns void
language plpgsql security definer set search_path = '' as $$
declare v private.hr_vacancies := private.hr_vacancy_for(p_id, 'hr.hire', true);
begin
  if p_seen is distinct from v.version then raise exception 'Somebody else changed this vacancy in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  if p_what = 'close' then
    if v.state = 'closed' then return; end if;
    update private.hr_vacancies set version = version + 1, state = 'closed', ended_on = private.org_today(organisation_id) where id = v.id;
  elsif p_what in ('show', 'hide') then
    update private.hr_vacancies set version = version + 1, on_page = (p_what = 'show') where id = v.id;
  else raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  perform private.hr_log(v.organisation_id, null, 'save_vacancy', jsonb_build_object('record_id', v.id));
end;
$$;

-- Vacancies in the caller's reach, and what the form needs.
create function public.hr_vacancies_list(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid constant uuid := (select auth.uid());
begin
  if p_org is null or not private.hr_can_hire(p_org) then raise exception 'You cannot see vacancies.' using errcode = '42501'; end if;
  if not private.hr_part_on(p_org, 'applicants') then return jsonb_build_object('on', false); end if;
  return jsonb_build_object('on', true, 'approval', (private.hr_settings_of(p_org)).vacancy_approval, 'can_hire', private.hr_can(p_org, 'hr.hire'),
    'vacancies', (
      select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'version', v.version, 'job', j.name, 'position_id', v.position_id, 'location_id', v.location_id, 'location', l.name,
          'department_id', v.department_id, 'department', d.name, 'places', v.places, 'hired', private.hr_vacancy_hired(v.id), 'hours', v.hours, 'pay_from_pence', v.pay_from_pence,
          'pay_to_pence', v.pay_to_pence, 'pay_per', v.pay_per, 'show_pay', v.show_pay, 'about', v.about, 'why', v.why, 'replaces_id', v.replaces_id,
          'replaces', (select private.person_name(p.preferred_name, p.full_name) from public.memberships m join public.profiles p on p.id = m.user_id where m.id = v.replaces_id),
          'note', v.note, 'score_questions', to_jsonb(v.score_questions), 'on_page', v.on_page, 'state', v.state, 'opened_on', v.opened_on, 'ended_on', v.ended_on,
          'decided_by', case when v.decided_by is not null then private.hr_case_name(v.decided_by) end, 'decided_at', v.decided_at, 'decision_note', v.decision_note,
          'asked_by', (select string_agg(private.hr_case_name(a), ', ') from unnest(v.authors) a), 'mine', v_uid = any (v.authors),
          'can_edit', x.hires, 'can_decide', v.state = 'asked' and x.approves and v_uid <> all (v.authors), 'applied_myself', x.applied)
        order by array_position('{asked,sent_back,open,filled,closed}'::text[], v.state), lower(j.name), v.created_at, v.id), '[]')
      from private.hr_vacancies v
      cross join lateral (select private.hr_place_ok(p_org, 'hr.hire', v.location_id, v.department_id) as hires,
                                 private.hr_place_ok(p_org, 'hr.approve', v.location_id, v.department_id) as approves, private.hr_applied_myself(v.id) as applied) x
      join public.job_positions j on j.id = v.position_id
      join public.locations l on l.id = v.location_id
      left join public.departments d on d.id = v.department_id
      where v.organisation_id = p_org and (x.hires or x.approves)),
    'jobs', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'name', j.name) order by lower(j.name), j.id), '[]') from public.job_positions j where j.organisation_id = p_org and j.archived_at is null),
    'locations', (
      select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'whole', private.hr_place_ok(p_org, 'hr.hire', l.id, null), 'departments', y.list) order by lower(l.name), l.id), '[]')
      from public.locations l
      cross join lateral (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name) order by lower(d.name), d.id), '[]') as list from public.departments d
                          where d.location_id = l.id and d.archived_at is null and private.hr_place_ok(p_org, 'hr.hire', l.id, d.id)) y
      where l.organisation_id = p_org and l.archived_at is null and (y.list <> '[]' or private.hr_place_ok(p_org, 'hr.hire', l.id, null))));
end;
$$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'private'::regnamespace
           and p.proname in ('hr_place_ok', 'hr_applied_myself', 'hr_vacancy_for', 'hr_can_hire', 'hr_place_people', 'hr_ask_approvers', 'hr_vacancy_hired') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace
           and p.proname in ('hr_ask_vacancy', 'hr_decide_vacancy', 'hr_vacancy_switch', 'hr_vacancies_list') loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
