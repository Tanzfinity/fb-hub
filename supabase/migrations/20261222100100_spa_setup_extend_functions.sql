-- Taventra Hub · Spa booking Phase 1, Task 1 (2/2): set-up functions (spa.manage only).
-- Every function is SECURITY DEFINER with an empty search_path and checks the caller first.
-- Tests: supabase/tests/spa_booking_test.sql (P1–P6).

-- Replaces the property's opening hours. p_rows: [{weekday 1–7, opens 'HH:MM', closes 'HH:MM'}].
create or replace function public.spa_save_opening_hours(p_org uuid, p_location uuid, p_rows jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb;
  v_day integer;
  v_opens time;
  v_closes time;
  a_day integer[] := '{}';
  a_opens time[] := '{}';
  a_closes time[] := '{}';
begin
  if not exists (select 1 from public.locations l where l.id = p_location and l.organisation_id = p_org) then
    raise exception 'You cannot change the spa set-up.' using errcode = '42501';
  end if;
  perform private.spa_require_manage(p_org, p_location);
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 50 then
    raise exception 'Send the opening hours as a list (up to 50 rows).' using errcode = '22023';
  end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    begin
      v_day := (r ->> 'weekday')::integer;
      v_opens := (r ->> 'opens')::time;
      v_closes := (r ->> 'closes')::time;
    exception when others then
      raise exception 'Each row needs a weekday and opening and closing times.' using errcode = '22023';
    end;
    if v_day is null or v_day not between 1 and 7 or v_opens is null or v_closes is null then
      raise exception 'Each row needs a weekday and opening and closing times.' using errcode = '22023';
    end if;
    if v_closes <= v_opens then
      raise exception 'Closing time must be after opening time.' using errcode = '22023';
    end if;
    a_day := a_day || v_day;
    a_opens := a_opens || v_opens;
    a_closes := a_closes || v_closes;
  end loop;
  if exists (select 1 from unnest(a_day, a_opens, a_closes) with ordinality a(d, o, c, i)
             join unnest(a_day, a_opens, a_closes) with ordinality b(d, o, c, i)
               on a.d = b.d and a.i < b.i and a.o < b.c and b.o < a.c) then
    raise exception 'Opening times on the same day overlap.' using errcode = '22023';
  end if;
  delete from public.spa_opening_hours where location_id = p_location and organisation_id = p_org;
  insert into public.spa_opening_hours (organisation_id, location_id, weekday, opens, closes)
  select p_org, p_location, x.d, x.o, x.c from unnest(a_day, a_opens, a_closes) x(d, o, c);
end;
$$;

create or replace function public.spa_save_closure(p_org uuid, p_location uuid, p_on date, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not exists (select 1 from public.locations l where l.id = p_location and l.organisation_id = p_org) then
    raise exception 'You cannot change the spa set-up.' using errcode = '42501';
  end if;
  perform private.spa_require_manage(p_org, p_location);
  if p_on is null then
    raise exception 'Choose a date.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_reason, '')) > 80 then
    raise exception 'The reason is up to 80 characters.' using errcode = '22023';
  end if;
  insert into public.spa_closures (organisation_id, location_id, on_date, reason)
  values (p_org, p_location, p_on, v_reason)
  on conflict (location_id, on_date) do update set reason = excluded.reason
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.spa_delete_closure(p_org uuid, p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_location uuid;
begin
  select c.location_id into v_location from public.spa_closures c where c.id = p_id and c.organisation_id = p_org;
  if v_location is null then
    raise exception 'You cannot change the spa set-up.' using errcode = '42501';
  end if;
  perform private.spa_require_manage(p_org, v_location);
  delete from public.spa_closures where id = p_id;
end;
$$;

create or replace function public.spa_save_equipment(p_org uuid, p_id uuid, p_location uuid, p_name text,
  p_quantity integer, p_archived boolean)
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
    select e.location_id into v_location from public.spa_equipment e where e.id = p_id and e.organisation_id = p_org;
    if v_location is null then
      raise exception 'You cannot change the spa set-up.' using errcode = '42501';
    end if;
  end if;
  perform private.spa_require_manage(p_org, v_location);
  if char_length(v_name) not between 1 and 60 then
    raise exception 'Give the equipment a name (up to 60 characters).' using errcode = '22023';
  end if;
  if coalesce(p_quantity, 0) not between 1 and 50 then
    raise exception 'The quantity is 1 to 50.' using errcode = '22023';
  end if;
  if v_id is null then
    insert into public.spa_equipment (organisation_id, location_id, name, quantity, archived_at)
    values (p_org, v_location, v_name, p_quantity, case when p_archived then now() end)
    returning id into v_id;
  else
    update public.spa_equipment set name = v_name, quantity = p_quantity,
      archived_at = case when p_archived then coalesce(archived_at, now()) end, updated_at = now()
    where id = v_id;
  end if;
  return v_id;
end;
$$;

-- Sets the booking extras of one treatment. Keys left out keep their value; "equipment", when sent,
-- replaces the list ([{equipment_id, units 1–5}], same property).
create or replace function public.spa_save_treatment_extras(p_org uuid, p_treatment uuid, p_extras jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.spa_treatments%rowtype;
  e jsonb;
begin
  select * into t from public.spa_treatments x where x.id = p_treatment and x.organisation_id = p_org;
  if t.id is null then
    raise exception 'You cannot change the spa set-up.' using errcode = '42501';
  end if;
  perform private.spa_require_manage(p_org, t.location_id);
  if p_extras is null or jsonb_typeof(p_extras) <> 'object' then
    raise exception 'Send the treatment details.' using errcode = '22023';
  end if;
  begin
    if p_extras ? 'price_pence' then t.price_pence := (p_extras ->> 'price_pence')::integer; end if;
    if p_extras ? 'vat_rate_bp' then t.vat_rate_bp := (p_extras ->> 'vat_rate_bp')::integer; end if;
    if p_extras ? 'category' then t.category := nullif(btrim(coalesce(p_extras ->> 'category', '')), ''); end if;
    if p_extras ? 'description' then t.description := nullif(btrim(coalesce(p_extras ->> 'description', '')), ''); end if;
    if p_extras ? 'turnover_minutes' then t.turnover_minutes := (p_extras ->> 'turnover_minutes')::integer; end if;
    if p_extras ? 'room_kinds' then
      t.room_kinds := coalesce(array(select jsonb_array_elements_text(p_extras -> 'room_kinds')), '{}');
    end if;
    if p_extras ? 'online' then t.online := (p_extras ->> 'online')::boolean; end if;
    if p_extras ? 'guests' then t.guests := (p_extras ->> 'guests')::integer; end if;
    if p_extras ? 'needs_therapist' then t.needs_therapist := (p_extras ->> 'needs_therapist')::boolean; end if;
  exception when others then
    raise exception 'Some treatment details are not valid.' using errcode = '22023';
  end;
  if coalesce(t.price_pence, -1) not between 0 and 1000000 then
    raise exception 'The price is £0 to £10,000.' using errcode = '22023';
  end if;
  if coalesce(t.vat_rate_bp, -1) not between 0 and 10000 then
    raise exception 'The VAT rate is 0%% to 100%%.' using errcode = '22023';
  end if;
  if char_length(coalesce(t.category, '')) > 40 or char_length(coalesce(t.description, '')) > 500 then
    raise exception 'The category is up to 40 characters and the description up to 500.' using errcode = '22023';
  end if;
  if t.turnover_minutes is not null and t.turnover_minutes not between 0 and 60 then
    raise exception 'Turnover is 0 to 60 minutes.' using errcode = '22023';
  end if;
  if not t.room_kinds <@ array['treatment', 'nail_bar', 'thermal', 'other']::text[] then
    raise exception 'Choose room kinds from the list.' using errcode = '22023';
  end if;
  if coalesce(t.guests, 0) not between 1 and 2 or t.online is null or t.needs_therapist is null then
    raise exception 'A treatment is for one guest or a couple.' using errcode = '22023';
  end if;
  if not t.needs_therapist and t.guests <> 1 then
    raise exception 'A session without a therapist is booked one guest at a time.' using errcode = '22023';
  end if;
  update public.spa_treatments set price_pence = t.price_pence, vat_rate_bp = t.vat_rate_bp, category = t.category,
    description = t.description, turnover_minutes = t.turnover_minutes, room_kinds = t.room_kinds, online = t.online,
    guests = t.guests, needs_therapist = t.needs_therapist, updated_at = now()
  where id = t.id;
  if p_extras ? 'equipment' then
    if jsonb_typeof(p_extras -> 'equipment') <> 'array' or jsonb_array_length(p_extras -> 'equipment') > 10 then
      raise exception 'Send up to 10 pieces of equipment.' using errcode = '22023';
    end if;
    delete from public.spa_treatment_equipment where treatment_id = t.id;
    for e in select * from jsonb_array_elements(p_extras -> 'equipment') loop
      if not exists (select 1 from public.spa_equipment q where q.id = (e ->> 'equipment_id')::uuid
                     and q.organisation_id = p_org and q.location_id = t.location_id and q.archived_at is null) then
        raise exception 'Choose equipment at this property.' using errcode = '22023';
      end if;
      if coalesce((e ->> 'units')::integer, 0) not between 1 and 5 then
        raise exception 'A treatment uses 1 to 5 units of a piece of equipment.' using errcode = '22023';
      end if;
      insert into public.spa_treatment_equipment (organisation_id, treatment_id, equipment_id, units)
      values (p_org, t.id, (e ->> 'equipment_id')::uuid, (e ->> 'units')::integer);
    end loop;
  end if;
end;
$$;

create or replace function public.spa_save_room_capacity(p_org uuid, p_room uuid, p_capacity integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_location uuid;
begin
  select r.location_id into v_location from public.spa_rooms r where r.id = p_room and r.organisation_id = p_org;
  if v_location is null then
    raise exception 'You cannot change the spa set-up.' using errcode = '42501';
  end if;
  perform private.spa_require_manage(p_org, v_location);
  if coalesce(p_capacity, 0) not between 1 and 20 then
    raise exception 'A room holds 1 to 20 guests.' using errcode = '22023';
  end if;
  update public.spa_rooms set capacity = p_capacity, updated_at = now() where id = p_room;
end;
$$;

create or replace function public.spa_save_booking_settings(p_org uuid, p_location uuid, p_turnover integer,
  p_retention integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.spa_require_manage(p_org, p_location);
  if coalesce(p_turnover, -1) not between 0 and 60 then
    raise exception 'Turnover is 0 to 60 minutes.' using errcode = '22023';
  end if;
  if coalesce(p_retention, 0) not between 1 and 84 then
    raise exception 'Keep guest contact details for 1 to 84 months.' using errcode = '22023';
  end if;
  insert into public.spa_settings (location_id, organisation_id, default_turnover_minutes, guest_retention_months,
    updated_by)
  values (p_location, p_org, p_turnover, p_retention, (select auth.uid()))
  on conflict (location_id) do update
    set default_turnover_minutes = excluded.default_turnover_minutes,
        guest_retention_months = excluded.guest_retention_months, updated_by = excluded.updated_by, updated_at = now();
end;
$$;

revoke all on function public.spa_save_opening_hours(uuid, uuid, jsonb), public.spa_save_closure(uuid, uuid, date, text),
  public.spa_delete_closure(uuid, uuid), public.spa_save_equipment(uuid, uuid, uuid, text, integer, boolean),
  public.spa_save_treatment_extras(uuid, uuid, jsonb), public.spa_save_room_capacity(uuid, uuid, integer),
  public.spa_save_booking_settings(uuid, uuid, integer, integer) from public, anon;
grant execute on function public.spa_save_opening_hours(uuid, uuid, jsonb), public.spa_save_closure(uuid, uuid, date, text),
  public.spa_delete_closure(uuid, uuid), public.spa_save_equipment(uuid, uuid, uuid, text, integer, boolean),
  public.spa_save_treatment_extras(uuid, uuid, jsonb), public.spa_save_room_capacity(uuid, uuid, integer),
  public.spa_save_booking_settings(uuid, uuid, integer, integer) to authenticated;
