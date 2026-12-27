-- Taventra Hub · Finance Part 3 (2/8): counting a till (27/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, task 2.
--
--  * Somebody with finance.count_till counts the tills of the properties they work at, without two-step sign-in. What comes back is their own count
--    and whether a till was counted: never sales, the till report or somebody else's amounts.
--  * A count is never changed. Counting again makes the next version. A count kept on a phone without signal is stored once (client_id), and does not
--    take the place of one that was made after it.
--  * What was paid out of the till is listed with the count. An amount that became a bill stays linked to it when the till is counted again.
--  * The lock is for one till and day, so that counting never waits while a month is worked out.
-- Tests: supabase/tests/fin_till_counts_test.sql

create table private.fin_till_counts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  location_id uuid not null,
  till_id uuid not null,
  day date not null,
  version integer not null check (version >= 1),
  notes jsonb not null,                                        -- how many of each note, by its value in pence
  coins_pence bigint not null check (coins_pence between 0 and 100000000),
  counted_pence bigint not null check (counted_pence between 0 and 10000000000),
  float_pence bigint not null check (float_pence >= 0),        -- as it was when it was counted
  card_pence bigint check (card_pence between 0 and 10000000000),  -- empty: no slip
  reason text check (char_length(btrim(reason)) between 2 and 500),
  client_id uuid not null,
  counted_by uuid references public.profiles (id) on delete set null,
  counted_at timestamptz not null,
  handed_in_at timestamptz not null default clock_timestamp(),
  unique (till_id, day, version),
  unique (organisation_id, client_id),
  unique (id, location_id),
  foreign key (till_id, location_id) references private.fin_tills (id, location_id) on delete cascade,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_till_counts_till_idx on private.fin_till_counts (till_id, location_id);
create index fin_till_counts_day_idx on private.fin_till_counts (location_id, organisation_id, day);
create index fin_till_counts_by_idx on private.fin_till_counts (counted_by);

create table private.fin_paid_out (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  count_id uuid not null,
  what text not null check (char_length(btrim(what)) between 2 and 120),
  pence bigint not null check (pence between 1 and 100000000),
  bill_id uuid references private.fin_bills (id) on delete set null,
  foreign key (count_id, location_id) references private.fin_till_counts (id, location_id) on delete cascade
);
create index fin_paid_out_count_idx on private.fin_paid_out (count_id, location_id);
create index fin_paid_out_org_idx on private.fin_paid_out (organisation_id);
create index fin_paid_out_bill_idx on private.fin_paid_out (bill_id);

alter table private.fin_till_counts enable row level security;
alter table private.fin_paid_out enable row level security;
revoke all on private.fin_till_counts, private.fin_paid_out from public, anon, authenticated;

create function private.require_count_till(p_org uuid, p_location uuid)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.module_member(p_org, 'finance') and private.has_permission(p_org, 'finance.count_till')
                  and (p_location is null or private.can_access_location(p_org, p_location)), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
end;
$$;

-- One till's day, and the whole day of a property: whoever counts, signs or reopens it takes this first.
create function private.fin_lock_day(p_location uuid, p_day date)
returns void
language sql security definer set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('finance day:' || p_location::text || p_day::text, 0));
$$;

-- Signed and not reopened. The next migration, which makes the days, gives it its real words.
create function private.fin_day_signed(p_location uuid, p_day date)
returns boolean
language sql stable security definer set search_path = '' as $$ select false $$;

-- The count that counts: the last version for each till.
create function private.fin_counts_of(p_location uuid, p_from date, p_to date)
returns setof private.fin_till_counts
language sql stable security definer set search_path = '' as $$
  select distinct on (c.till_id, c.day) c.* from private.fin_till_counts c
  where c.location_id = p_location and c.day between p_from and p_to order by c.till_id, c.day, c.version desc;
$$;

create function public.fin_my_tills(p_org uuid, p_day date default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date;
  v_day date;
begin
  perform private.require_count_till(p_org, null);
  v_today := private.fin_trading_day(now(), (private.fin_settings_of(p_org)).day_ends_at);
  v_day := least(coalesce(p_day, v_today), v_today);
  return jsonb_build_object('today', v_today, 'day', v_day, 'properties', coalesce((
    select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name,
      'closed', private.fin_day_signed(l.id, v_day) or private.fin_month_locked(p_org, l.id, v_day, v_day),
      'tills', (
        select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'float_pence', t.float_pence, 'counted', c.id is not null,
          'mine', case when c.counted_by = (select auth.uid()) then jsonb_build_object(
            'notes', c.notes, 'coins_pence', c.coins_pence, 'counted_pence', c.counted_pence, 'float_pence', c.float_pence, 'card_pence', c.card_pence,
            'reason', c.reason, 'handed_in_at', c.handed_in_at,
            'paid_out', coalesce((select jsonb_agg(jsonb_build_object('what', o.what, 'pence', o.pence) order by o.what, o.id) from private.fin_paid_out o where o.count_id = c.id), '[]')) end)
          order by t.created_at, t.id)
        from private.fin_tills t left join private.fin_counts_of(l.id, v_day, v_day) c on c.till_id = t.id
        where t.location_id = l.id and t.archived_at is null)) order by l.name, l.id)
    from public.locations l
    where l.organisation_id = p_org and l.archived_at is null and private.can_access_location(p_org, l.id) and private.fin_closes_days(l.id, v_day)
      and exists (select 1 from private.fin_tills t where t.location_id = l.id and t.archived_at is null)), '[]'));
end;
$$;

create function public.fin_hand_in_count(p_org uuid, p_till uuid, p_day date, p_client_id uuid, p_payload jsonb)
returns uuid
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  v_till private.fin_tills;
  v_old private.fin_till_counts;
  v_same private.fin_till_counts;
  v_id uuid;
  v_at timestamptz;
  v_notes bigint;
  v_paid jsonb;
  v_carried record;
  v_n integer;
begin
  select * into v_till from private.fin_tills t where t.id = p_till and t.organisation_id = p_org;
  if v_till.id is null then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  perform private.require_count_till(p_org, v_till.location_id);
  if p_day is null or p_client_id is null then raise exception 'Choose the day.' using errcode = '22023'; end if;
  perform private.fin_check_day(p_day);
  perform private.fin_lock_day(v_till.location_id, p_day);

  select * into v_same from private.fin_till_counts c where c.organisation_id = p_org and c.client_id = p_client_id;
  if v_same.id is not null then
    if v_same.counted_by is distinct from (select auth.uid()) or v_same.till_id <> p_till or v_same.day <> p_day then
      raise exception 'That count was already handed in for another till or day.' using errcode = '22023';
    end if;
    return v_same.id;
  end if;

  if v_till.archived_at is not null then raise exception 'That till is not used any more.' using errcode = '22023'; end if;
  if p_day > private.fin_trading_day(now(), (private.fin_settings_of(p_org)).day_ends_at) then
    raise exception 'That day has not started yet.' using errcode = '22023';
  end if;
  if not private.fin_closes_days(v_till.location_id, p_day) then
    raise exception 'This property does not close that day.' using errcode = '22023';
  end if;
  if private.fin_day_signed(v_till.location_id, p_day) or private.fin_month_locked(p_org, v_till.location_id, p_day, p_day) then
    raise exception 'That day is closed. Ask a manager to open it again.' using errcode = '22023';
  end if;

  if jsonb_typeof(p_payload) is distinct from 'object'
     or exists (select 1 from jsonb_object_keys(p_payload) k where k not in ('notes', 'coins_pence', 'card_pence', 'reason', 'paid_out', 'counted_at'))
     or jsonb_typeof(p_payload -> 'notes') is distinct from 'object' or jsonb_typeof(p_payload -> 'coins_pence') is distinct from 'number'
     or exists (select 1 from jsonb_each(p_payload -> 'notes') n where n.key not in ('5000', '2000', '1000', '500') or n.value #>> '{}' !~ '^\d{1,6}$' or jsonb_typeof(n.value) <> 'number')
     or coalesce(jsonb_typeof(p_payload -> 'paid_out'), 'array') <> 'array' then
    raise exception 'That count is not complete. Check each box.' using errcode = '22023';
  end if;
  v_paid := coalesce(p_payload -> 'paid_out', '[]');
  if jsonb_array_length(v_paid) > 30 then raise exception 'A count can list up to 30 things paid from the till.' using errcode = '22023'; end if;
  select coalesce(sum(n.key::bigint * (n.value #>> '{}')::bigint), 0) into v_notes from jsonb_each(p_payload -> 'notes') n;

  begin
    v_at := coalesce((p_payload ->> 'counted_at')::timestamptz, now());
    if v_at > now() + interval '5 minutes' then raise exception using errcode = '22008'; end if;
    select * into v_old from private.fin_till_counts c where c.till_id = p_till and c.day = p_day order by c.version desc limit 1;
    if v_old.counted_at > v_at then
      raise exception 'This till was counted again after your count. Tell a manager what you counted.' using errcode = '22023';
    end if;
    insert into private.fin_till_counts (organisation_id, location_id, till_id, day, version, notes, coins_pence, counted_pence, float_pence, card_pence, reason, client_id, counted_by, counted_at)
    values (p_org, v_till.location_id, p_till, p_day, coalesce(v_old.version, 0) + 1, p_payload -> 'notes', (p_payload ->> 'coins_pence')::bigint,
      v_notes + (p_payload ->> 'coins_pence')::bigint, v_till.float_pence, (p_payload ->> 'card_pence')::bigint, nullif(btrim(p_payload ->> 'reason'), ''),
      p_client_id, (select auth.uid()), v_at)
    returning id into v_id;
    -- what already became a bill stays on its bill, whoever counts again
    for v_carried in select o.what, o.pence, o.bill_id from private.fin_paid_out o join private.fin_bills b on b.id = o.bill_id and b.voided_at is null where o.count_id = v_old.id loop
      insert into private.fin_paid_out (organisation_id, location_id, count_id, what, pence, bill_id) values (p_org, v_till.location_id, v_id, v_carried.what, v_carried.pence, v_carried.bill_id);
      select (e.n - 1)::integer into v_n from jsonb_array_elements(v_paid) with ordinality e(x, n)
      where btrim(e.x ->> 'what') = v_carried.what and e.x ->> 'pence' = v_carried.pence::text order by e.n limit 1;
      if found then v_paid := v_paid - v_n; end if;
    end loop;
    insert into private.fin_paid_out (organisation_id, location_id, count_id, what, pence)
    select p_org, v_till.location_id, v_id, btrim(e ->> 'what'), (e ->> 'pence')::bigint from jsonb_array_elements(v_paid) e;
  exception
    when check_violation or not_null_violation or data_exception then
      if sqlerrm like 'This till was counted again%' then raise; end if;
      raise exception 'That count is not complete. Check each box, and say what each payment from the till was for.' using errcode = '22023';
  end;
  perform private.fin_audit(p_org, 'insert', 'fin_till_counts', v_id, array['count']);
  return v_id;
end;
$$;

revoke all on function private.require_count_till(uuid, uuid), private.fin_lock_day(uuid, date), private.fin_day_signed(uuid, date),
  private.fin_counts_of(uuid, date, date) from public, anon, authenticated;
revoke all on function public.fin_my_tills(uuid, date), public.fin_hand_in_count(uuid, uuid, date, uuid, jsonb) from public, anon;
grant execute on function public.fin_my_tills(uuid, date), public.fin_hand_in_count(uuid, uuid, date, uuid, jsonb) to authenticated;
