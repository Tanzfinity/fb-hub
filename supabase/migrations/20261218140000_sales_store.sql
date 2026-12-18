-- Taventra Hub · Sales store (takings), owner approved 18/12/2026.
-- One place for sales per site, used for labour against real sales:
--  * connected tills and hotel systems write through integration_write_sales() (service role
--    only, called by the integrations sync worker for an open run); source = provider key.
--    Till sales are kept by the hour (starts_at); a system may also send whole days.
--  * where nothing is connected, managers type a day's figures with takings_save()
--    (takings.manage); source = 'manual'.
--  * sales_daily() gives one figure per site, day and type of sale. Figures from connected
--    systems win: a typed figure for the same site, day and type is then ignored, and typing
--    over a day a system has filled is refused.
-- Money is net of VAT, in pence. Reading needs the Rota module, takings.manage and access to
-- the site. Typed changes are written to the audit log.
-- Tests: supabase/tests/sales_store_test.sql.

insert into public.permissions (key, module_key, description) values
  ('takings.manage', 'rota', 'Enter and see takings (sales and covers) for the sites they work at')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select key, 'takings.manage' from public.role_templates
where key in ('owner', 'admin', 'general_manager', 'manager')
on conflict do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, 'takings.manage'
from public.roles r
where r.is_system and r.key in ('owner', 'admin', 'general_manager', 'manager')
on conflict do nothing;

create table public.sales_records (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  -- London calendar day the sales belong to
  day date not null,
  -- start of the hour for hourly till figures; null for a whole day
  starts_at timestamptz check (starts_at is null or date_trunc('hour', starts_at) = starts_at),
  stream text not null check (stream in ('food_drink', 'rooms', 'events', 'spa', 'other')),
  -- 'manual' for typed figures, otherwise the integration provider key
  source text not null check (source ~ '^[a-z][a-z0-9_]{1,40}$'),
  connection_id uuid references public.integration_connections (id) on delete set null,
  net_pence bigint check (net_pence is null or net_pence between 0 and 100000000000),
  covers integer check (covers is null or covers between 0 and 100000),
  transactions integer check (transactions is null or transactions between 0 and 1000000),
  note text check (note is null or (char_length(note) between 1 and 200 and note = btrim(note))),
  entered_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (source <> 'manual' or (starts_at is null and connection_id is null)),
  check (source = 'manual' or note is null),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
comment on table public.sales_records is
  'Sales per site: typed by managers (source manual, whole days) or sent by connected tills and hotel systems (hourly or daily). Net of VAT, in pence. No customer data. Written only by functions.';
create unique index sales_records_key
  on public.sales_records (location_id, day, stream, source, (coalesce(starts_at, '-infinity'::timestamptz)));
create index sales_records_org_day on public.sales_records (organisation_id, day);
create index sales_records_location_org on public.sales_records (location_id, organisation_id);
create index sales_records_connection on public.sales_records (connection_id);
create index sales_records_entered_by on public.sales_records (entered_by);

alter table public.sales_records enable row level security;
revoke all on public.sales_records from public, anon, authenticated;
grant select on public.sales_records to authenticated;

create policy "Takings managers see their sites' sales"
  on public.sales_records for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('takings.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in
                       (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );

-- Typed figures are audited; synced figures are not (they arrive every hour and the sync
-- history already records each run).
create trigger sales_records_audit_typed after insert or update on public.sales_records
  for each row when (new.source = 'manual') execute function private.audit_row_change('organisation_id');
create trigger sales_records_audit_typed_delete after delete on public.sales_records
  for each row when (old.source = 'manual') execute function private.audit_row_change('organisation_id');

-- Typed takings for one site, day and type of sale. Empty sales and covers remove the typed
-- figure. Refused when a connected system has sent figures for that site, day and type.
create function public.takings_save(
  p_org uuid, p_location uuid, p_day date, p_stream text, p_net_pence bigint, p_covers integer, p_note text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Europe/London')::date;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if (select auth.uid()) is null
     or not private.module_member(p_org, 'rota')
     or not private.has_permission(p_org, 'takings.manage') then
    raise exception 'You don''t have permission to enter takings.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.locations l where l.id = p_location and l.organisation_id = p_org) then
    raise exception 'Choose one of your sites.' using errcode = 'P0001';
  end if;
  if not private.can_access_location(p_org, p_location) then
    raise exception 'You don''t work at this site.' using errcode = '42501';
  end if;
  if p_stream is null or p_stream not in ('food_drink', 'rooms', 'events', 'spa', 'other') then
    raise exception 'Choose the type of sales.' using errcode = 'P0001';
  end if;
  if p_day is null or p_day > v_today then
    raise exception 'Takings can only be entered for today or earlier.' using errcode = 'P0001';
  end if;
  if p_day < v_today - 731 then
    raise exception 'Takings can be entered for the last two years only.' using errcode = 'P0001';
  end if;
  if p_net_pence is not null and (p_net_pence < 0 or p_net_pence > 100000000000) then
    raise exception 'Enter sales of £0 or more.' using errcode = 'P0001';
  end if;
  if p_covers is not null and (p_covers < 0 or p_covers > 100000) then
    raise exception 'Enter covers between 0 and 100,000.' using errcode = 'P0001';
  end if;
  if char_length(v_note) > 200 then
    raise exception 'Keep the note to 200 characters.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.sales_records s
             where s.location_id = p_location and s.day = p_day and s.stream = p_stream
               and s.source <> 'manual') then
    raise exception 'A connected system has sent sales for this day, so they can''t be typed over.' using errcode = 'P0001';
  end if;

  if p_net_pence is null and p_covers is null then
    delete from public.sales_records s
    where s.location_id = p_location and s.day = p_day and s.stream = p_stream and s.source = 'manual';
    return;
  end if;

  insert into public.sales_records as s (organisation_id, location_id, day, stream, source, net_pence, covers, note, entered_by)
  values (p_org, p_location, p_day, p_stream, 'manual', p_net_pence, p_covers, v_note, (select auth.uid()))
  on conflict (location_id, day, stream, source, (coalesce(starts_at, '-infinity'::timestamptz)))
  do update set net_pence = excluded.net_pence, covers = excluded.covers, note = excluded.note,
                entered_by = excluded.entered_by, updated_at = now();
end;
$$;

-- Sales sent by a connected till or hotel system during an open sync run. Each row is
-- {"starts_at": "<hour, ISO>"} or {"day": "YYYY-MM-DD"}, with net_pence and optional covers,
-- transactions and stream (default: food_drink for a till, rooms for a hotel system).
-- A repeat of the same hour or day replaces it. Returns the number of rows written.
create function public.integration_write_sales(p_run uuid, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conn public.integration_connections;
  v_today date := (now() at time zone 'Europe/London')::date;
  v_row jsonb;
  v_starts timestamptz;
  v_day date;
  v_stream text;
  v_net bigint;
  v_covers integer;
  v_tx integer;
  v_n integer := 0;
begin
  select c.* into v_conn
  from public.integration_sync_runs r
  join public.integration_connections c on c.id = r.connection_id
  where r.id = p_run and r.status = 'running' and r.claimed_at > now() - interval '15 minutes';
  if v_conn.id is null then
    raise exception 'This sync run is not open.' using errcode = 'P0001';
  end if;
  if v_conn.kind not in ('epos', 'pms') or v_conn.location_id is null then
    raise exception 'Sales come only from a till or hotel system connected to one site.' using errcode = 'P0001';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then
    raise exception 'Send sales as a list of up to 2,000 rows.' using errcode = 'P0001';
  end if;

  for v_row in select value from jsonb_array_elements(p_rows) loop
    begin
      if jsonb_typeof(v_row) <> 'object' then
        raise exception 'bad row';
      end if;
      v_starts := (v_row ->> 'starts_at')::timestamptz;
      v_day := coalesce((v_starts at time zone 'Europe/London')::date, (v_row ->> 'day')::date);
      v_stream := coalesce(v_row ->> 'stream', case v_conn.kind when 'pms' then 'rooms' else 'food_drink' end);
      v_net := (v_row ->> 'net_pence')::bigint;
      v_covers := (v_row ->> 'covers')::integer;
      v_tx := (v_row ->> 'transactions')::integer;
    exception when others then
      raise exception 'A sales row could not be read.' using errcode = 'P0001';
    end;
    if v_day is null or v_day > v_today or v_day < v_today - 731
       or (v_starts is not null and (date_trunc('hour', v_starts) <> v_starts or v_starts > now()))
       or v_stream not in ('food_drink', 'rooms', 'events', 'spa', 'other')
       or v_net is null or v_net < 0 or v_net > 100000000000
       or (v_covers is not null and (v_covers < 0 or v_covers > 100000))
       or (v_tx is not null and (v_tx < 0 or v_tx > 1000000)) then
      raise exception 'A sales row has values out of range.' using errcode = 'P0001';
    end if;

    insert into public.sales_records as s (organisation_id, location_id, day, starts_at, stream, source,
                                           connection_id, net_pence, covers, transactions)
    values (v_conn.organisation_id, v_conn.location_id, v_day, v_starts, v_stream, v_conn.provider,
            v_conn.id, v_net, v_covers, v_tx)
    on conflict (location_id, day, stream, source, (coalesce(starts_at, '-infinity'::timestamptz)))
    do update set net_pence = excluded.net_pence, covers = excluded.covers,
                  transactions = excluded.transactions, connection_id = excluded.connection_id,
                  updated_at = now();
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- One figure per site, day and type of sale, for the signed-in person (RLS applies).
-- Connected systems win over typed figures; typed_ignored says a typed figure was set aside.
create function public.sales_daily(p_org uuid, p_from date, p_to date)
returns table (
  location_id uuid, day date, stream text, net_pence bigint, covers bigint, transactions bigint,
  sources text[], typed_ignored boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  with rows as (
    select s.location_id, s.day, s.stream, s.source, s.net_pence, s.covers, s.transactions
    from public.sales_records s
    where s.organisation_id = p_org and s.day between p_from and p_to
      and p_to >= p_from and p_to - p_from <= 400
  ),
  keyed as (
    select r.*, bool_or(r.source <> 'manual') over (partition by r.location_id, r.day, r.stream) as has_system
    from rows r
  )
  select k.location_id, k.day, k.stream,
         sum(k.net_pence)::bigint, sum(k.covers)::bigint, sum(k.transactions)::bigint,
         array_agg(distinct k.source order by k.source),
         bool_or(k.has_system) and exists (
           select 1 from rows m where m.location_id = k.location_id and m.day = k.day
             and m.stream = k.stream and m.source = 'manual')
  from keyed k
  where not (k.has_system and k.source = 'manual')
  group by k.location_id, k.day, k.stream
  order by k.day, k.location_id, k.stream;
$$;

revoke all on function public.takings_save(uuid, uuid, date, text, bigint, integer, text) from public, anon;
revoke all on function public.integration_write_sales(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.sales_daily(uuid, date, date) from public, anon;
grant execute on function public.takings_save(uuid, uuid, date, text, bigint, integer, text) to authenticated;
grant execute on function public.integration_write_sales(uuid, jsonb) to service_role;
grant execute on function public.sales_daily(uuid, date, date) to authenticated;
