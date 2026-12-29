-- Taventra Hub · Accident record (plan "HR: the 7 pillars", task 7).
--
--  * "An accident happened" and the place stay in Issues, where managers make it safe. Name and injury go only to
--    private.hr_accidents, read by hr.view holders who reach the property (two-step sign-in) and by the person who was hurt.
--    Whoever writes it can't read it back. The issue never holds a name or an injury.
--  * [V] RIDDOR 2013 (read 29/12/2026 on legislation.gov.uk): Sch. 1 paras 5 to 11 and 18 to 21, what a record holds; reg. 4(1), specified
--    injuries; reg. 4(2), more than 7 days off, not counting the day of the accident, reported within 15 days of it; Sch. 1 para. 1,
--    the others notified without delay and reported within 10 days; reg. 5, somebody not at work taken from the scene to hospital;
--    reg. 12, records kept 3 years, more than 3 days off is recorded.
--  * hr_accident_prompts() only lists what the answers match. A person decides; the app sends nothing.
--  * A change keeps the old words in private.hr_accident_changes. The HR access log gets the id of the record, never a name.
-- Test: supabase/tests/hr_accidents_test.sql.
create table private.hr_accidents (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  incident_id uuid unique references public.incident_reports (id) on delete set null,
  location_id uuid references public.locations (id) on delete set null,
  version integer not null default 1,
  happened_on date not null,
  happened_at time not null,
  place text not null check (char_length(place) between 2 and 200),
  what_happened text not null check (char_length(what_happened) between 2 and 4000),
  at_work boolean not null,
  person_user uuid,                           -- no foreign key: the record outlives the account
  person_name text not null check (char_length(person_name) between 2 and 120),
  person_job text not null check (char_length(person_job) between 2 and 120),       -- job, or what they were here: guest, supplier
  injury text not null check (char_length(injury) between 2 and 2000),
  injury_kinds text[] not null default '{}' check (injury_kinds <@ '{death,fracture,amputation,sight,crush,burn,scalping,unconscious,enclosed_space}'::text[]),
  to_hospital boolean not null default false,
  first_aid text check (char_length(first_aid) <= 1000),
  back_on date,
  days_off text not null default 'not_known' check (days_off in ('none', 'to_3', 'over_3', 'over_7', 'not_known')),
  report_choice text not null default 'open' check (report_choice in ('open', 'reported', 'not_reportable', 'advice')),
  choice_reason text check (char_length(choice_reason) between 3 and 1000),
  reported_on date,
  reported_how text check (reported_how in ('online', 'phone', 'other')),
  reference text check (char_length(reference) <= 60),
  entered_by uuid,
  entered_on date not null,
  changed_at timestamptz not null default now(),
  check (report_choice <> 'reported' or num_nonnulls(reported_on, reported_how) = 2),
  check (report_choice <> 'not_reportable' or choice_reason is not null)
);
create index hr_accidents_org_idx on private.hr_accidents (organisation_id, happened_on desc);
create index hr_accidents_location_idx on private.hr_accidents (location_id);
create index hr_accidents_person_idx on private.hr_accidents (person_user);
create table private.hr_accident_changes (
  id uuid primary key default gen_random_uuid(),
  accident_id uuid not null references private.hr_accidents (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  version integer not null,
  before jsonb not null,
  changed_by uuid,
  changed_by_name text not null,
  changed_at timestamptz not null default clock_timestamp(),
  unique (accident_id, version)
);
create index hr_accident_changes_org_idx on private.hr_accident_changes (organisation_id);
alter table private.hr_accidents enable row level security;
alter table private.hr_accident_changes enable row level security;
revoke all on private.hr_accidents, private.hr_accident_changes from public, anon, authenticated, service_role;
insert into private.hr_log_actions (action) values ('view_accidents'), ('view_accident'), ('change_accident') on conflict do nothing;

-- What the answers match: {at_work, injury_kinds, to_hospital, days_off}. Keys only; the page has the words and the HSE link.
create function public.hr_accident_prompts(p jsonb)
returns text[]
language sql immutable set search_path = '' as $$
  select array_remove(array[
    case when p -> 'injury_kinds' ? 'death' then 'death' end,
    case when (p ->> 'at_work')::boolean and jsonb_array_length(coalesce(p -> 'injury_kinds', '[]')) > 0 and not (p -> 'injury_kinds' ? 'death') then 'specified' end,
    case when not (p ->> 'at_work')::boolean and (p ->> 'to_hospital')::boolean and not coalesce(p -> 'injury_kinds' ? 'death', false) then 'visitor_hospital' end,
    case when (p ->> 'at_work')::boolean and p ->> 'days_off' = 'over_7' then 'over_7' end,
    case when (p ->> 'at_work')::boolean and p ->> 'days_off' = 'over_3' then 'over_3' end], null);
$$;

-- Days off, not counting the day of the accident: back on the 9th after an accident on the 1st is 7 days.
create function private.hr_accident_days(p_on date, p_back date)
returns text
language sql immutable set search_path = '' as $$
  select case when p_back is null then null when p_back - p_on - 1 <= 0 then 'none' when p_back - p_on - 1 <= 3 then 'to_3'
              when p_back - p_on - 1 <= 7 then 'over_3' else 'over_7' end;
$$;

create function private.hr_accident_reach(p_org uuid, p_location uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select private.hr_can(p_org, 'hr.view')
    and case when p_location is null then private.has_permission(p_org, 'locations.access_all')
             else (select auth.uid()) in (select private.members_with_permission(p_org, 'hr.view', p_location)) end;
$$;

-- Puts what was sent over a record and checks it. Every refusal is in plain words; none repeats what was written.
create function private.hr_accident_put(a private.hr_accidents, p_payload jsonb, p_keys text[])
returns private.hr_accidents
language plpgsql stable security definer set search_path = '' as $$
declare
  c_check constant text := 'Please check the details and try again.';
  k text;
  v text;
  v_today date := private.org_today(a.organisation_id);
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or pg_column_size(p_payload) > 40000 then raise exception '%', c_check using errcode = 'P0001'; end if;
  for k in select jsonb_object_keys(p_payload) loop
    if k <> all (p_keys) then raise exception '%', c_check using errcode = 'P0001'; end if;
  end loop;
  begin
    if p_payload ? 'happened_on' then a.happened_on := nullif(p_payload ->> 'happened_on', '')::date; end if;
    if p_payload ? 'happened_at' then a.happened_at := nullif(p_payload ->> 'happened_at', '')::time; end if;
    if p_payload ? 'back_on' then a.back_on := nullif(p_payload ->> 'back_on', '')::date; end if;
    if p_payload ? 'reported_on' then a.reported_on := nullif(p_payload ->> 'reported_on', '')::date; end if;
    if p_payload ? 'at_work' then a.at_work := (p_payload ->> 'at_work')::boolean; end if;
    if p_payload ? 'to_hospital' then a.to_hospital := (p_payload ->> 'to_hospital')::boolean; end if;
    if p_payload ? 'injury_kinds' then a.injury_kinds := array(select distinct x from jsonb_array_elements_text(p_payload -> 'injury_kinds') x order by 1); end if;
  exception when others then raise exception '%', c_check using errcode = 'P0001';
  end;
  if p_payload ? 'place' then a.place := btrim(p_payload ->> 'place'); end if;
  if p_payload ? 'what_happened' then a.what_happened := btrim(p_payload ->> 'what_happened'); end if;
  if p_payload ? 'person_job' then a.person_job := btrim(p_payload ->> 'person_job'); end if;
  if p_payload ? 'injury' then a.injury := btrim(p_payload ->> 'injury'); end if;
  if p_payload ? 'first_aid' then a.first_aid := nullif(btrim(p_payload ->> 'first_aid'), ''); end if;
  if p_payload ? 'days_off' then a.days_off := p_payload ->> 'days_off'; end if;
  if p_payload ? 'report_choice' then a.report_choice := p_payload ->> 'report_choice'; end if;
  if p_payload ? 'choice_reason' then a.choice_reason := nullif(btrim(p_payload ->> 'choice_reason'), ''); end if;
  if p_payload ? 'reported_how' then a.reported_how := nullif(p_payload ->> 'reported_how', ''); end if;
  if p_payload ? 'reference' then a.reference := nullif(btrim(p_payload ->> 'reference'), ''); end if;
  if p_payload ? 'person' then
    a.person_user := null; a.person_name := null;
    if jsonb_typeof(p_payload -> 'person') <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    v := p_payload -> 'person' ->> 'user_id';
    if v is not null then
      select m.user_id into a.person_user from public.memberships m where m.organisation_id = a.organisation_id and m.user_id = private.try_uuid(v) and m.status = 'active';
      if a.person_user is null then raise exception 'Choose who was hurt from the list, or write the name.' using errcode = 'P0001'; end if;
      a.person_name := private.hr_case_name(a.person_user);
    else
      a.person_name := btrim(p_payload -> 'person' ->> 'name');
    end if;
  end if;

  if a.happened_on is null or a.happened_on > v_today or a.happened_on < v_today - 3650 or a.happened_at is null then
    raise exception 'Give the day and time it happened. It can''t be in the future.' using errcode = 'P0001'; end if;
  if coalesce(char_length(a.place), 0) not between 2 and 200 then raise exception 'Say where it happened, for example "Cellar steps".' using errcode = 'P0001'; end if;
  if coalesce(char_length(a.what_happened), 0) not between 2 and 4000 then raise exception 'Say in a few words what happened (up to 4,000 characters).' using errcode = 'P0001'; end if;
  if a.at_work is null then raise exception 'Say whether the person was at work.' using errcode = 'P0001'; end if;
  if coalesce(char_length(a.person_name), 0) not between 2 and 120 then raise exception 'Choose who was hurt from the list, or write the name.' using errcode = 'P0001'; end if;
  if coalesce(char_length(a.person_job), 0) not between 2 and 120 then raise exception 'Write the person''s job, or what they were here, for example "Guest".' using errcode = 'P0001'; end if;
  if coalesce(char_length(a.injury), 0) not between 2 and 2000 then raise exception 'Say what the injury is.' using errcode = 'P0001'; end if;
  if a.injury_kinds is null or not (a.injury_kinds <@ '{death,fracture,amputation,sight,crush,burn,scalping,unconscious,enclosed_space}'::text[]) or a.to_hospital is null
     or char_length(a.first_aid) > 1000 or char_length(a.reference) > 60
     or a.days_off is null or a.days_off not in ('none', 'to_3', 'over_3', 'over_7', 'not_known')
     or a.report_choice is null or a.report_choice not in ('open', 'reported', 'not_reportable', 'advice') or a.reported_how not in ('online', 'phone', 'other') then
    raise exception '%', c_check using errcode = 'P0001';
  end if;
  if a.back_on is not null then
    if a.back_on < a.happened_on or a.back_on > a.happened_on + 3650 then raise exception 'The first day back can''t be before the accident.' using errcode = 'P0001'; end if;
    a.days_off := private.hr_accident_days(a.happened_on, a.back_on);
  end if;
  if a.report_choice = 'reported' and (a.reported_on is null or a.reported_how is null or a.reported_on > v_today or a.reported_on < a.happened_on) then
    raise exception 'Give the day it was reported and how.' using errcode = 'P0001'; end if;
  if a.report_choice = 'not_reportable' and coalesce(char_length(a.choice_reason), 0) not between 3 and 1000 then
    raise exception 'Say why you decided that it doesn''t have to be reported.' using errcode = 'P0001'; end if;
  if a.choice_reason is not null and char_length(a.choice_reason) not between 3 and 1000 then raise exception '%', c_check using errcode = 'P0001'; end if;
  return a;
end;
$$;

-- The private half of a report the caller has just sent. Not for pages: hr_report_accident() calls it.
create function public.hr_add_accident(p_incident uuid, p_payload jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare i public.incident_reports; a private.hr_accidents;
begin
  select * into i from public.incident_reports where id = p_incident and reported_by = (select auth.uid()) and kind = 'accident';
  if i.id is null or not private.has_permission(i.organisation_id, 'incidents.report') then
    raise exception 'You cannot send this.' using errcode = '42501';
  end if;
  if not private.hr_part_on(i.organisation_id, 'accidents') then raise exception 'Accident records are not set up yet.' using errcode = 'P0001'; end if;
  if exists (select 1 from private.hr_accidents where incident_id = i.id) then raise exception 'This report already has its record.' using errcode = 'P0001'; end if;
  a.id := gen_random_uuid(); a.organisation_id := i.organisation_id; a.incident_id := i.id; a.location_id := i.location_id; a.version := 1;
  a.injury_kinds := '{}'; a.to_hospital := false; a.days_off := 'not_known'; a.report_choice := 'open';
  a.entered_by := (select auth.uid()); a.entered_on := private.org_today(i.organisation_id); a.changed_at := now();
  a := private.hr_accident_put(a, p_payload, '{happened_on,happened_at,place,what_happened,at_work,person,person_job,injury,injury_kinds,to_hospital,first_aid}');
  insert into private.hr_accidents select a.*;
  perform private.notify(a.organisation_id, u, 'hr.accident_added', 'An accident was reported', null, '/issues/accidents')
  from private.members_with_permission(a.organisation_id, 'hr.view', a.location_id) u;
end;
$$;

-- One step for the form: the issue (as the person, under the rules of Issues) and the private record. Both or none.
create function public.hr_report_accident(p_org uuid, p_issue jsonb, p_payload jsonb)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare v_id uuid;
begin
  insert into public.incident_reports (organisation_id, location_id, department_id, kind, severity, title, description)
  values (p_org, (p_issue ->> 'location_id')::uuid, nullif(p_issue ->> 'department_id', '')::uuid, 'accident', p_issue ->> 'severity', 'An accident happened', nullif(btrim(p_issue ->> 'make_safe'), ''))
  returning id into v_id;
  perform public.hr_add_accident(v_id, p_payload);
  return v_id;
end;
$$;

create function private.hr_accident_json(a private.hr_accidents)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select (to_jsonb(a) - '{organisation_id,entered_by,person_user,changed_at}'::text[])
    || jsonb_build_object('location', (select l.name from public.locations l where l.id = a.location_id), 'person_here', a.person_user is not null,
         'prompts', to_jsonb(public.hr_accident_prompts(to_jsonb(a))),
         'report_by', (select min(a.happened_on + case when x = 'over_7' then 15 else 10 end) from unnest(public.hr_accident_prompts(to_jsonb(a))) x where x <> 'over_3'));
$$;

create function public.hr_accidents_list(p_org uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then raise exception 'You cannot see this.' using errcode = '42501'; end if;
  perform private.hr_log(p_org, null, 'view_accidents', null);
  return jsonb_build_object('on', private.hr_part_on(p_org, 'accidents'),
    'accidents', (select coalesce(jsonb_agg(jsonb_build_object('id', x.j -> 'id', 'person_name', x.j -> 'person_name', 'happened_on', x.j -> 'happened_on', 'location_id', x.j -> 'location_id',
                    'location', x.j -> 'location', 'at_work', x.j -> 'at_work', 'days_off', x.j -> 'days_off', 'report_choice', x.j -> 'report_choice', 'prompts', x.j -> 'prompts', 'report_by', x.j -> 'report_by')
                    order by x.j ->> 'happened_on' desc, x.j ->> 'id'), '[]')
                  from (select private.hr_accident_json(a) as j from private.hr_accidents a
                        where a.organisation_id = p_org and private.hr_accident_reach(p_org, a.location_id) order by a.happened_on desc, a.id limit 1000) x));
end;
$$;

-- HR reads everything; the person who was hurt reads what was written about them, without the reasons for the report.
create function public.hr_accident(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a private.hr_accidents;
begin
  select * into a from private.hr_accidents where id = p_id;
  if a.id is not null and private.hr_accident_reach(a.organisation_id, a.location_id) then
    perform private.hr_log(a.organisation_id, null, 'view_accident', jsonb_build_object('record_id', a.id));
    return private.hr_accident_json(a) || jsonb_build_object('can_edit', true, 'entered_by_name', private.hr_case_name(a.entered_by),
      'changes', (select coalesce(jsonb_agg(jsonb_build_object('version', c.version, 'by', c.changed_by_name, 'at', c.changed_at, 'before', c.before) order by c.version desc), '[]')
                  from private.hr_accident_changes c where c.accident_id = a.id));
  elsif a.person_user = (select auth.uid()) and private.is_org_member(a.organisation_id) and private.module_enabled(a.organisation_id, 'hr_pay') then
    return (private.hr_accident_json(a) - '{choice_reason,incident_id,prompts,report_by,version}'::text[]) || jsonb_build_object('can_edit', false);
  end if;
  raise exception 'Not found.' using errcode = 'P0002';
end;
$$;

create function public.hr_my_accidents(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not private.is_org_member(p_org) or not private.module_enabled(p_org, 'hr_pay') then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'happened_on', a.happened_on, 'place', a.place) order by a.happened_on desc, a.id), '[]')
          from private.hr_accidents a where a.organisation_id = p_org and a.person_user = (select auth.uid()));
end;
$$;

-- What Me and Report an issue link to: Speak up when it is on or something was sent, and accident records about the person.
create function public.hr_my_pages(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not private.is_org_member(p_org) or not private.module_enabled(p_org, 'hr_pay') then
    return jsonb_build_object('speak_up', false, 'speak_up_on', false, 'accidents_on', false, 'accidents', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'speak_up', private.hr_part_on(p_org, 'speak_up') or public.hr_my_reports(p_org) <> '[]'::jsonb,
    'speak_up_on', private.hr_part_on(p_org, 'speak_up'),
    'accidents_on', private.hr_part_on(p_org, 'accidents'),          -- the form for a new accident asks more
    'accidents', public.hr_my_accidents(p_org));
end;
$$;

create function public.hr_save_accident(p_id uuid, p_seen integer, p_payload jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare a private.hr_accidents; b private.hr_accidents; v_before jsonb;
begin
  select * into a from private.hr_accidents where id = p_id;
  if a.id is null or not private.hr_accident_reach(a.organisation_id, a.location_id) then raise exception 'Not found.' using errcode = 'P0002'; end if;
  select * into a from private.hr_accidents where id = p_id for update;
  if a.id is null then raise exception 'Not found.' using errcode = 'P0002'; end if;
  if p_seen is distinct from a.version then raise exception 'Somebody else changed this record in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  b := private.hr_accident_put(a, p_payload, '{happened_on,happened_at,place,what_happened,at_work,person,person_job,injury,injury_kinds,to_hospital,first_aid,days_off,back_on,report_choice,choice_reason,reported_on,reported_how,reference}');
  if to_jsonb(b) = to_jsonb(a) then return a.version; end if;
  -- only what changes, as it was
  select jsonb_object_agg(e.key, e.value) into v_before from jsonb_each(to_jsonb(a)) e where e.value is distinct from to_jsonb(b) -> e.key;
  insert into private.hr_accident_changes (accident_id, organisation_id, version, before, changed_by, changed_by_name)
  values (a.id, a.organisation_id, a.version, v_before - 'person_user', (select auth.uid()), private.hr_case_name((select auth.uid())));
  update private.hr_accidents x set version = a.version + 1, changed_at = now(), happened_on = b.happened_on, happened_at = b.happened_at, place = b.place, what_happened = b.what_happened,
    at_work = b.at_work, person_user = b.person_user, person_name = b.person_name, person_job = b.person_job, injury = b.injury, injury_kinds = b.injury_kinds, to_hospital = b.to_hospital,
    first_aid = b.first_aid, back_on = b.back_on, days_off = b.days_off, report_choice = b.report_choice, choice_reason = b.choice_reason, reported_on = b.reported_on,
    reported_how = b.reported_how, reference = b.reference
  where x.id = a.id;
  perform private.hr_log(a.organisation_id, null, 'change_accident', jsonb_build_object('record_id', a.id));
  return a.version + 1;
end;
$$;

-- Kept from the day of the entry; a hold on the person keeps it.
create function private.hr_purge_accidents(p_today date, p_limit integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  with due as (
    select a.id from private.hr_accidents a
    where a.entered_on + make_interval(months => private.hr_keep_months(a.organisation_id, 'accidents')) < p_today
      and not private.hr_held(a.organisation_id, 'accidents', a.id, (select m.id from public.memberships m where m.organisation_id = a.organisation_id and m.user_id = a.person_user))
    order by a.entered_on, a.id limit greatest(coalesce(p_limit, 500), 1) for update of a skip locked
  ), gone as (delete from private.hr_accidents a using due where a.id = due.id returning a.id)
  select count(*) into n from gone;
  return n;
end;
$$;
update private.hr_retention_kinds set purge_fn = 'hr_purge_accidents' where kind = 'accidents';

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'private'::regnamespace and (p.proname ~ '^hr_accident' or p.proname = 'hr_purge_accidents') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace
           and p.proname in ('hr_accident', 'hr_accidents_list', 'hr_my_accidents', 'hr_add_accident', 'hr_report_accident', 'hr_save_accident', 'hr_accident_prompts', 'hr_my_pages') loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
