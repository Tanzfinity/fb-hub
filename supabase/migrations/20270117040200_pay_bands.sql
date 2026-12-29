-- Taventra Hub · Pay bands, a market figure with its source, and pay compared inside the business (plan "HR: the 7 pillars", task 12).
--
--  * private.pay_bands: from and to for a position, for the whole business or one property, from a day on. A band is a note, never a block.
--  * Pay compared: the middle of what people in one position are paid today. One split of people only (position and way of being paid), with
--    no total, no filter and no date, so a hidden group of fewer than 5 can't be worked out from the others. A band of one property
--    does not split a position. Somebody limited to some properties gets the figures of the people there.
--  * private.pay_market: a figure that a person typed, never without its source and day.
-- Test: supabase/tests/pay_bands_test.sql. Rollback: docs/rollback/2027-01-17-hr-pay.sql.
insert into private.hr_log_actions (action) values ('view_pay_bands'), ('save_pay_band'), ('save_pay_market') on conflict do nothing;

create table private.pay_bands (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  position_id uuid not null,
  location_id uuid,
  pay_type text not null check (pay_type in ('hourly', 'salary')),
  min_pence integer not null check (min_pence between 1 and 100000000),
  max_pence integer not null check (max_pence between 1 and 100000000),
  from_on date not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default clock_timestamp(),
  foreign key (position_id, organisation_id) references public.job_positions (id, organisation_id) on delete cascade,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  check (max_pence >= min_pence),
  unique nulls not distinct (position_id, location_id, pay_type, from_on)
);
create index pay_bands_org_idx on private.pay_bands (organisation_id);
create index pay_bands_position_idx on private.pay_bands (position_id, organisation_id);
create index pay_bands_location_idx on private.pay_bands (location_id, organisation_id);
create index pay_bands_updated_by_idx on private.pay_bands (updated_by);

create table private.pay_market (
  position_id uuid not null,
  pay_type text not null check (pay_type in ('hourly', 'salary')),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  pence integer not null check (pence between 1 and 100000000),
  source text not null check (char_length(btrim(source)) between 3 and 200),
  seen_on date not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (position_id, pay_type),
  foreign key (position_id, organisation_id) references public.job_positions (id, organisation_id) on delete cascade
);
create index pay_market_position_idx on private.pay_market (position_id, organisation_id);
create index pay_market_org_idx on private.pay_market (organisation_id);
create index pay_market_updated_by_idx on private.pay_market (updated_by);

alter table private.pay_bands enable row level security;
alter table private.pay_market enable row level security;
revoke all on private.pay_bands, private.pay_market from public, anon, authenticated;

-- The one position and property that count for a person: their own, primary first.
create function private.pay_position(p_membership uuid)
returns table (position_id uuid, location_id uuid)
language sql stable security definer set search_path = '' as $$
  select a.job_position_id, a.location_id from public.employee_assignments a
  where a.membership_id = p_membership and a.job_position_id is not null
  order by a.added_from_elsewhere, a.is_primary desc, a.is_main_department desc, a.created_at, a.id limit 1;
$$;

-- The band of a position on a day: the property's own before the one of the whole business.
create function private.pay_band_on(p_position uuid, p_location uuid, p_pay_type text, p_day date)
returns private.pay_bands
language sql stable security definer set search_path = '' as $$
  select b.* from private.pay_bands b
  where b.position_id = p_position and b.pay_type = p_pay_type and b.from_on <= p_day and (b.location_id is null or b.location_id = p_location)
  order by b.location_id is null, b.from_on desc limit 1;
$$;

-- below, inside or above; null without a position or a band.
create function private.pay_band_place(p_membership uuid, p_pay_type text, p_pence integer, p_day date)
returns text
language sql stable security definer set search_path = '' as $$
  select case when b.id is null then null when p_pence < b.min_pence then 'below' when p_pence > b.max_pence then 'above' else 'inside' end
  from private.pay_position(p_membership) x, lateral private.pay_band_on(x.position_id, x.location_id, p_pay_type, p_day) b;
$$;

create function public.pay_bands(p_org uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_today date; v_out jsonb; v_all boolean;
begin
  if p_org is null or not private.hr_can(p_org, 'pay.manage') then raise exception 'You cannot see pay bands.' using errcode = '42501'; end if;
  v_today := private.org_today(p_org);
  v_all := private.has_permission(p_org, 'locations.access_all');
  with people as materialized (
    select m.id, private.person_name(p.preferred_name, p.full_name) as name, x.position_id, x.location_id, r.pay_type, r.amount_pence, b.min_pence as floor_pence
    from public.memberships m
    left join public.profiles p on p.id = m.user_id
    cross join lateral private.pay_position(m.id) x
    cross join lateral private.rate_on(m.id, v_today) r
    left join lateral private.pay_band_on(x.position_id, x.location_id, r.pay_type, v_today) b on true
    where m.organisation_id = p_org and m.status = 'active' and m.deleted_at is null and r.id is not null and m.id in (select private.rls_hr_people('pay.manage'))
  ), grp as (
    select position_id, pay_type, count(*)::integer as n, percentile_cont(0.5) within group (order by amount_pence) as middle from people group by 1, 2
  ), kinds as (
    select position_id, pay_type from grp
    union select b.position_id, b.pay_type from private.pay_bands b where b.organisation_id = p_org and (b.location_id is null or v_all or private.can_access_location(p_org, b.location_id))
    union select k.position_id, k.pay_type from private.pay_market k where k.organisation_id = p_org
  )
  select jsonb_build_object(
    'can_edit_all', v_all,
    'groups', (select coalesce(jsonb_agg(jsonb_build_object('position_id', j.id, 'position', j.name, 'pay_type', k.pay_type, 'people', coalesce(g.n, 0),
        'middle_pence', case when g.n >= 5 then round(g.middle::numeric)::integer end,
        'market', (select jsonb_build_object('pence', mk.pence, 'source', mk.source, 'seen_on', mk.seen_on) from private.pay_market mk where mk.position_id = j.id and mk.pay_type = k.pay_type),
        -- in force today, and those that start later
        'bands', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'location_id', b.location_id, 'location', l.name, 'min_pence', b.min_pence, 'max_pence', b.max_pence, 'from', b.from_on)
                            order by b.location_id is not null, l.name, b.from_on), '[]')
                  from private.pay_bands b left join public.locations l on l.id = b.location_id
                  where b.position_id = j.id and b.pay_type = k.pay_type and (b.location_id is null or v_all or private.can_access_location(p_org, b.location_id))
                    and not exists (select 1 from private.pay_bands n where n.position_id = b.position_id and n.pay_type = b.pay_type
                                    and n.location_id is not distinct from b.location_id and n.from_on > b.from_on and n.from_on <= v_today)))
        order by lower(j.name), k.pay_type), '[]')
      from kinds k join public.job_positions j on j.id = k.position_id left join grp g on g.position_id = k.position_id and g.pay_type = k.pay_type),
    'with_band', (select count(*) from people where floor_pence is not null),
    'below', (select coalesce(jsonb_agg(jsonb_build_object('membership_id', x.id, 'name', x.name, 'position', j.name) order by lower(x.name), x.id), '[]')
              from people x join public.job_positions j on j.id = x.position_id where x.amount_pence < x.floor_pence),
    'positions', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'name', j.name) order by lower(j.name), j.id), '[]') from public.job_positions j where j.organisation_id = p_org and j.archived_at is null)
  ) into v_out;
  perform private.hr_log(p_org, null, 'view_pay_bands', null);
  return v_out;
end;
$$;

-- A band of the whole business needs every property. The same position, property and day again corrects that band.
create function private.require_pay_band(p_org uuid, p_position uuid, p_location uuid)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not private.hr_can(p_org, 'pay.manage') or not coalesce(case when p_location is null then private.has_permission(p_org, 'locations.access_all')
                                                                                 else private.can_access_location(p_org, p_location) end, false) then
    raise exception 'You cannot change this pay band.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.job_positions j where j.id = p_position and j.organisation_id = p_org)
     or p_location is not null and not exists (select 1 from public.locations l where l.id = p_location and l.organisation_id = p_org) then
    raise exception 'Choose a position.' using errcode = 'P0001';
  end if;
end;
$$;

create function public.pay_save_band(p_org uuid, p_position uuid, p_location uuid, p_pay_type text, p_min_pence integer, p_max_pence integer, p_from date)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform private.require_pay_band(p_org, p_position, p_location);
  if p_pay_type is null or p_pay_type not in ('hourly', 'salary') or p_min_pence is null or p_max_pence is null or p_min_pence < 1 or p_max_pence > 100000000 or p_max_pence < p_min_pence then
    raise exception 'The end of a band can''t be lower than its start.' using errcode = 'P0001';
  end if;
  if p_from is null or p_from not between date '2000-01-01' and private.org_today(p_org) + 731 then raise exception 'Choose a start day, up to two years from now.' using errcode = 'P0001'; end if;
  insert into private.pay_bands (organisation_id, position_id, location_id, pay_type, min_pence, max_pence, from_on, updated_by)
  values (p_org, p_position, p_location, p_pay_type, p_min_pence, p_max_pence, p_from, (select auth.uid()))
  on conflict (position_id, location_id, pay_type, from_on) do update set min_pence = excluded.min_pence, max_pence = excluded.max_pence, updated_by = excluded.updated_by, updated_at = clock_timestamp()
  returning id into v_id;
  perform private.hr_log(p_org, null, 'save_pay_band', jsonb_build_object('position_id', p_position));
  return v_id;
end;
$$;

-- Removes one band; the one before it counts again.
create function public.pay_remove_band(p_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare b private.pay_bands;
begin
  select * into b from private.pay_bands where id = p_id for update;
  if b.id is null or not private.is_org_member(b.organisation_id) then raise exception 'Pay band not found.' using errcode = 'P0002'; end if;
  perform private.require_pay_band(b.organisation_id, b.position_id, b.location_id);
  delete from private.pay_bands where id = b.id;
  perform private.hr_log(b.organisation_id, null, 'save_pay_band', jsonb_build_object('position_id', b.position_id, 'removed', true));
end;
$$;

-- p_pence null takes the figure away.
create function public.pay_save_market(p_org uuid, p_position uuid, p_pay_type text, p_pence integer, p_source text, p_seen_on date)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_pay_band(p_org, p_position, null);
  if p_pay_type is null or p_pay_type not in ('hourly', 'salary') then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  if p_pence is null then delete from private.pay_market where position_id = p_position and pay_type = p_pay_type;
  else
    if char_length(btrim(coalesce(p_source, ''))) not between 3 and 200 or p_seen_on is null or p_seen_on > private.org_today(p_org) or p_seen_on < date '2000-01-01' then
      raise exception 'Say where the market figure comes from and when you saw it.' using errcode = 'P0001';
    end if;
    if p_pence not between 1 and 100000000 then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
    insert into private.pay_market (organisation_id, position_id, pay_type, pence, source, seen_on, updated_by) values (p_org, p_position, p_pay_type, p_pence, btrim(p_source), p_seen_on, (select auth.uid()))
    on conflict (position_id, pay_type) do update set pence = excluded.pence, source = excluded.source, seen_on = excluded.seen_on, updated_by = excluded.updated_by, updated_at = clock_timestamp();
  end if;
  perform private.hr_log(p_org, null, 'save_pay_market', jsonb_build_object('position_id', p_position));
end;
$$;

revoke all on function private.pay_position(uuid), private.pay_band_on(uuid, uuid, text, date), private.pay_band_place(uuid, text, integer, date), private.require_pay_band(uuid, uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.pay_bands(uuid), public.pay_save_band(uuid, uuid, uuid, text, integer, integer, date), public.pay_remove_band(uuid),
  public.pay_save_market(uuid, uuid, text, integer, text, date) from public, anon;
grant execute on function public.pay_bands(uuid), public.pay_save_band(uuid, uuid, uuid, text, integer, integer, date), public.pay_remove_band(uuid),
  public.pay_save_market(uuid, uuid, text, integer, text, date) to authenticated;
