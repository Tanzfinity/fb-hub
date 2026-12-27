-- Taventra Hub · Finance Part 3 (1/8): daily close, set-up and permissions (27/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, task 1.
--
--  * finance.count_till: count a till and hand it in. It needs no two-step sign-in, because it shows nothing but the person's own count.
--    finance.close_day: sign a day that somebody else counted. System roles get them as their templates say.
--  * Each property chooses for itself. Until it does, daily close is off and nothing else in Finance changes.
--  * A till is put away, never deleted: days that were closed name it.
-- Tests: supabase/tests/fin_close_setup_test.sql

insert into public.permissions (key, module_key, description) values
  ('finance.count_till', 'finance', 'Count a till and hand in the count (shows no sales)'),
  ('finance.close_day', 'finance', 'Sign and close a day that someone else counted')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select k, 'finance.count_till' from unnest(array['owner', 'admin', 'general_manager', 'manager']) k
union all select k, 'finance.close_day' from unnest(array['owner', 'admin', 'general_manager']) k
on conflict do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key in ('finance.count_till', 'finance.close_day')
on conflict do nothing;

create table private.fin_close_settings (
  location_id uuid primary key,
  organisation_id uuid not null,
  from_day date,                                               -- empty: daily close is not used here
  second_person boolean not null default true,
  hide_report boolean not null default true,
  reason_over_pence bigint not null default 0 check (reason_over_pence between 0 and 1000000),
  count_window_days integer not null default 1 check (count_window_days between 0 and 7),
  pay_types text[] not null default '{bank,voucher,guest_account,other}'
    check (pay_types <@ '{bank,voucher,guest_account,other}'::text[]),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_close_settings_location_idx on private.fin_close_settings (location_id, organisation_id);
create index fin_close_settings_org_idx on private.fin_close_settings (organisation_id);
create index fin_close_settings_updated_by_idx on private.fin_close_settings (updated_by);

create table private.fin_tills (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  location_id uuid not null,
  name text not null check (name = btrim(name) and char_length(name) between 2 and 60),
  float_pence bigint not null default 0 check (float_pence between 0 and 10000000),
  created_at timestamptz not null default clock_timestamp(),
  archived_at timestamptz,
  unique (id, location_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_tills_location_idx on private.fin_tills (location_id, organisation_id);
create index fin_tills_org_idx on private.fin_tills (organisation_id);
create unique index fin_tills_name_idx on private.fin_tills (location_id, lower(name)) where archived_at is null;

alter table private.fin_close_settings enable row level security;
alter table private.fin_tills enable row level security;
revoke all on private.fin_close_settings, private.fin_tills from public, anon, authenticated;

create function private.fin_close_settings_of(p_org uuid, p_location uuid)
returns private.fin_close_settings
language plpgsql stable security definer set search_path = '' as $$
declare s private.fin_close_settings;
begin
  select * into s from private.fin_close_settings x where x.location_id = p_location and x.organisation_id = p_org;
  if not found then
    s.location_id := p_location; s.organisation_id := p_org; s.second_person := true; s.hide_report := true;
    s.reason_over_pence := 0; s.count_window_days := 1; s.pay_types := '{bank,voucher,guest_account,other}';
  end if;
  return s;
end;
$$;

create function private.fin_closes_days(p_location uuid, p_day date)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.fin_close_settings s where s.location_id = p_location and s.from_day <= p_day);
$$;

create function public.fin_close_setup(p_org uuid, p_location uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_location is null then raise exception 'Choose a property.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.view', p_location);
  return jsonb_build_object(
    'settings', to_jsonb(private.fin_close_settings_of(p_org, p_location)) - array['location_id', 'organisation_id', 'updated_by', 'updated_at'],
    'tills', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'float_pence', t.float_pence, 'archived', t.archived_at is not null)
                                        order by t.archived_at is not null, t.created_at, t.id)
                       from private.fin_tills t where t.location_id = p_location and t.organisation_id = p_org), '[]'));
end;
$$;

create function public.fin_save_close_setup(p_org uuid, p_location uuid, p_payload jsonb)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  v_keys constant text[] := array['from_day', 'second_person', 'hide_report', 'reason_over_pence', 'count_window_days', 'pay_types'];
  v_from date;
  v_types text[];
begin
  if p_location is null then raise exception 'Choose a property.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.manage', p_location);
  if jsonb_typeof(p_payload) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p_payload) k where k <> all (v_keys))
     or (p_payload ? 'pay_types' and jsonb_typeof(p_payload -> 'pay_types') is distinct from 'array') then
    raise exception 'Those settings are not valid.' using errcode = '22023';
  end if;
  v_from := (p_payload ->> 'from_day')::date;
  perform private.fin_check_day(v_from);
  if v_from > private.org_today(p_org) + 366 then
    raise exception 'That date is too far away. Check the year.' using errcode = '22023';
  end if;
  if p_payload ? 'pay_types' then
    v_types := array(select jsonb_array_elements_text(p_payload -> 'pay_types'));
    if cardinality(v_types) <> (select count(distinct t) from unnest(v_types) t) then
      raise exception 'Those settings are not valid.' using errcode = '22023';
    end if;
  end if;
  perform private.fin_lock(p_org);
  if v_from is not null and v_from is distinct from (private.fin_close_settings_of(p_org, p_location)).from_day
     and private.fin_month_locked(p_org, p_location, v_from, v_from) then
    raise exception 'That month is closed. Choose a day after the last closed month.' using errcode = '22023';
  end if;
  insert into private.fin_close_settings (location_id, organisation_id) values (p_location, p_org) on conflict do nothing;
  begin
    update private.fin_close_settings x set
      from_day = case when p_payload ? 'from_day' then v_from else x.from_day end,
      second_person = case when p_payload ? 'second_person' then (p_payload ->> 'second_person')::boolean else x.second_person end,
      hide_report = case when p_payload ? 'hide_report' then (p_payload ->> 'hide_report')::boolean else x.hide_report end,
      reason_over_pence = case when p_payload ? 'reason_over_pence' then (p_payload ->> 'reason_over_pence')::bigint else x.reason_over_pence end,
      count_window_days = case when p_payload ? 'count_window_days' then (p_payload ->> 'count_window_days')::integer else x.count_window_days end,
      pay_types = coalesce(v_types, x.pay_types),
      updated_by = (select auth.uid()), updated_at = now()
    where x.location_id = p_location;
  exception
    when check_violation or not_null_violation or data_exception then
      raise exception 'Those settings are not valid.' using errcode = '22023';
  end;
  -- how near the month end a count may be decides what the month's stock is worth
  if p_payload ? 'count_window_days' then perform private.fin_mark_stale(p_org, false, p_location, null, null); end if;
  perform private.fin_audit(p_org, 'update', 'fin_close_settings', p_location, array(select k from jsonb_object_keys(p_payload) k order by k));
end;
$$;

create function public.fin_save_till(p_org uuid, p_location uuid, p_id uuid, p_name text, p_float_pence bigint, p_archived boolean)
returns uuid
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  v_id uuid;
begin
  if p_location is null then raise exception 'Choose a property.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.manage', p_location);
  perform private.fin_lock(p_org);
  begin
    if p_id is null then
      if (select count(*) from private.fin_tills t where t.location_id = p_location and t.archived_at is null) >= 50 then
        raise exception 'A property can have up to 50 tills.' using errcode = '22023';
      end if;
      insert into private.fin_tills (organisation_id, location_id, name, float_pence) values (p_org, p_location, btrim(p_name), p_float_pence) returning id into v_id;
    else
      update private.fin_tills t set name = btrim(p_name), float_pence = p_float_pence,
        archived_at = case when coalesce(p_archived, false) then coalesce(t.archived_at, now()) end
      where t.id = p_id and t.location_id = p_location and t.organisation_id = p_org returning t.id into v_id;
      if v_id is null then raise exception 'That till was not found.' using errcode = '22023'; end if;
    end if;
  exception
    when unique_violation then raise exception 'There is already a till with this name here.' using errcode = '22023';
    when check_violation or not_null_violation then
      raise exception 'Give the till a name of 2 to 60 letters, and a float of £0 to £100,000.' using errcode = '22023';
  end;
  perform private.fin_audit(p_org, case when p_id is null then 'insert' else 'update' end, 'fin_tills', v_id, array['name', 'float_pence', 'archived']);
  return v_id;
end;
$$;

revoke all on function private.fin_close_settings_of(uuid, uuid), private.fin_closes_days(uuid, date) from public, anon, authenticated;
revoke all on function public.fin_close_setup(uuid, uuid), public.fin_save_close_setup(uuid, uuid, jsonb),
  public.fin_save_till(uuid, uuid, uuid, text, bigint, boolean) from public, anon;
grant execute on function public.fin_close_setup(uuid, uuid), public.fin_save_close_setup(uuid, uuid, jsonb),
  public.fin_save_till(uuid, uuid, uuid, text, bigint, boolean) to authenticated;
