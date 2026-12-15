-- Taventra Hub · Spa & Wellness v0 (3/3 of Task 1): the access helper and set-up functions.
-- Every function is SECURITY DEFINER with an empty search_path, checks the caller first and
-- is the only way to write the set-up tables. Tests: supabase/tests/spa_test.sql (S2–S4).

-- Module member + permission + the property + the property's Spa department.
create or replace function private.spa_can(p_org uuid, p_location uuid, p_perm text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_org is not null and p_location is not null
    and private.module_member(p_org, 'spa')
    and private.has_permission(p_org, p_perm)
    and private.can_access_location(p_org, p_location)
    and private.can_access_department(p_org, p_location,
          (select s.department_id from public.spa_settings s where s.location_id = p_location and s.organisation_id = p_org));
$$;
revoke all on function private.spa_can(uuid, uuid, text) from public;

create or replace function private.spa_require_manage(p_org uuid, p_location uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not coalesce(private.spa_can(p_org, p_location, 'spa.manage'), false)
     or not exists (select 1 from public.locations l where l.id = p_location and l.organisation_id = p_org) then
    raise exception 'You cannot change the spa set-up.' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.spa_require_manage(uuid, uuid) from public;

create or replace function public.spa_save_settings(p_org uuid, p_location uuid, p_department uuid, p_idle_minutes integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.spa_require_manage(p_org, p_location);
  if p_department is not null and not exists (
    select 1 from public.departments d where d.id = p_department and d.organisation_id = p_org
      and d.archived_at is null and (d.location_id is null or d.location_id = p_location)) then
    raise exception 'Choose a department at this property.' using errcode = '22023';
  end if;
  if coalesce(p_idle_minutes, 10) not between 1 and 60 then
    raise exception 'The consultation screen must close after 1 to 60 idle minutes.' using errcode = '22023';
  end if;
  insert into public.spa_settings (location_id, organisation_id, department_id, consult_idle_minutes, updated_by)
  values (p_location, p_org, p_department, coalesce(p_idle_minutes, 10), (select auth.uid()))
  on conflict (location_id) do update
    set department_id = excluded.department_id, consult_idle_minutes = excluded.consult_idle_minutes,
        updated_by = excluded.updated_by, updated_at = now();
end;
$$;

create or replace function public.spa_save_room(p_org uuid, p_id uuid, p_location uuid, p_name text, p_kind text,
  p_archived boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := p_id;
  v_location uuid := p_location;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if p_id is not null then
    select r.location_id into v_location from public.spa_rooms r where r.id = p_id and r.organisation_id = p_org;
    if v_location is null then
      raise exception 'You cannot change the spa set-up.' using errcode = '42501';
    end if;
  end if;
  perform private.spa_require_manage(p_org, v_location);
  if char_length(v_name) not between 1 and 60 then
    raise exception 'Give the room a name (up to 60 characters).' using errcode = '22023';
  end if;
  if coalesce(p_kind, '') not in ('treatment', 'nail_bar', 'thermal', 'other') then
    raise exception 'Choose a kind of room.' using errcode = '22023';
  end if;
  if v_id is null then
    insert into public.spa_rooms (organisation_id, location_id, name, kind, archived_at, created_by)
    values (p_org, v_location, v_name, p_kind, case when p_archived then now() end, (select auth.uid()))
    returning id into v_id;
  else
    update public.spa_rooms set name = v_name, kind = p_kind,
      archived_at = case when p_archived then coalesce(archived_at, now()) end, updated_at = now()
    where id = v_id;
  end if;
  return v_id;
end;
$$;

create or replace function public.spa_save_treatment(p_org uuid, p_id uuid, p_location uuid, p_name text,
  p_minutes integer, p_needs_consultation boolean, p_external_code text, p_archived boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := p_id;
  v_location uuid := p_location;
  v_name text := btrim(coalesce(p_name, ''));
  v_code text := nullif(btrim(coalesce(p_external_code, '')), '');
begin
  if p_id is not null then
    select t.location_id into v_location from public.spa_treatments t where t.id = p_id and t.organisation_id = p_org;
    if v_location is null then
      raise exception 'You cannot change the spa set-up.' using errcode = '42501';
    end if;
  end if;
  perform private.spa_require_manage(p_org, v_location);
  if char_length(v_name) not between 1 and 80 then
    raise exception 'Give the treatment a name (up to 80 characters).' using errcode = '22023';
  end if;
  if coalesce(p_minutes, 0) not between 5 and 480 then
    raise exception 'A treatment lasts 5 to 480 minutes.' using errcode = '22023';
  end if;
  if v_code is not null and char_length(v_code) > 40 then
    raise exception 'The booking-system code is up to 40 characters.' using errcode = '22023';
  end if;
  if v_id is null then
    insert into public.spa_treatments (organisation_id, location_id, name, minutes, needs_consultation, external_code,
      archived_at, created_by)
    values (p_org, v_location, v_name, p_minutes, coalesce(p_needs_consultation, false), v_code,
      case when p_archived then now() end, (select auth.uid()))
    returning id into v_id;
  else
    update public.spa_treatments set name = v_name, minutes = p_minutes,
      needs_consultation = coalesce(p_needs_consultation, false), external_code = v_code,
      archived_at = case when p_archived then coalesce(archived_at, now()) end, updated_at = now()
    where id = v_id;
  end if;
  return v_id;
end;
$$;

-- Replaces the list of treatments one person does. The caller must manage spa set-up at
-- every property whose treatments are added or removed.
create or replace function public.spa_set_therapist_treatments(p_org uuid, p_membership uuid, p_treatments uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loc uuid;
begin
  if not exists (select 1 from public.memberships m where m.id = p_membership and m.organisation_id = p_org) then
    raise exception 'You cannot change the spa set-up.' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(coalesce(p_treatments, '{}')) x
             where not exists (select 1 from public.spa_treatments t where t.id = x and t.organisation_id = p_org)) then
    raise exception 'You cannot change the spa set-up.' using errcode = '42501';
  end if;
  for v_loc in
    select distinct t.location_id from public.spa_treatments t
    where t.organisation_id = p_org
      and (t.id = any (coalesce(p_treatments, '{}'))
           or t.id in (select l.treatment_id from public.spa_therapist_treatments l where l.membership_id = p_membership))
  loop
    perform private.spa_require_manage(p_org, v_loc);
  end loop;
  delete from public.spa_therapist_treatments l
  where l.membership_id = p_membership and l.treatment_id <> all (coalesce(p_treatments, '{}'));
  insert into public.spa_therapist_treatments (organisation_id, membership_id, treatment_id)
  select p_org, p_membership, x from unnest(coalesce(p_treatments, '{}')) x
  on conflict do nothing;
end;
$$;

create or replace function public.spa_publish_consent_form(p_org uuid, p_location uuid, p_title text, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.spa_require_manage(p_org, p_location);
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 120
     or char_length(btrim(coalesce(p_body, ''))) not between 1 and 10000 then
    raise exception 'Give the consent form a title (up to 120 characters) and wording.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('spa_consent_form:' || p_location::text, 0));
  insert into public.spa_consent_form_versions (organisation_id, location_id, version, title, body, published_by)
  values (p_org, p_location,
          coalesce((select max(v.version) from public.spa_consent_form_versions v where v.location_id = p_location), 0) + 1,
          btrim(p_title), btrim(p_body), (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;

-- Questions: a JSON array of 1–50 objects {id, text, type}, type yes_no or text, ids unique.
create or replace function public.spa_publish_consult_form(p_org uuid, p_location uuid, p_questions jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.spa_require_manage(p_org, p_location);
  if p_questions is null or jsonb_typeof(p_questions) <> 'array'
     or jsonb_array_length(p_questions) not between 1 and 50
     or exists (
       select 1 from jsonb_array_elements(p_questions) q
       where jsonb_typeof(q) <> 'object'
          or jsonb_typeof(q -> 'id') is distinct from 'string'
          or char_length(q ->> 'id') not between 1 and 40
          or jsonb_typeof(q -> 'text') is distinct from 'string'
          or char_length(btrim(q ->> 'text')) not between 1 and 300
          or coalesce(q ->> 'type', '') not in ('yes_no', 'text')
          or (select count(*) from jsonb_object_keys(q)) <> 3)
     or (select count(distinct q ->> 'id') from jsonb_array_elements(p_questions) q) <> jsonb_array_length(p_questions) then
    raise exception 'Each question needs an id, its wording and a type (yes or no, or text).' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('spa_consult_form:' || p_location::text, 0));
  insert into public.spa_consult_form_versions (organisation_id, location_id, version, questions, published_by)
  values (p_org, p_location,
          coalesce((select max(v.version) from public.spa_consult_form_versions v where v.location_id = p_location), 0) + 1,
          p_questions, (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;

do $g$
declare
  f text;
begin
  foreach f in array array[
    'public.spa_save_settings(uuid, uuid, uuid, integer)',
    'public.spa_save_room(uuid, uuid, uuid, text, text, boolean)',
    'public.spa_save_treatment(uuid, uuid, uuid, text, integer, boolean, text, boolean)',
    'public.spa_set_therapist_treatments(uuid, uuid, uuid[])',
    'public.spa_publish_consent_form(uuid, uuid, text, text)',
    'public.spa_publish_consult_form(uuid, uuid, jsonb)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end
$g$;
