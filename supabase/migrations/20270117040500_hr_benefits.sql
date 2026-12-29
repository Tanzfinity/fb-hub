-- Taventra Hub · Benefits: what the business offers and who joined (plan "HR: the 7 pillars", task 14).
--
--  * private.hr_benefits: what there is, from whom, for whom. private.hr_benefit_members: offered, joined, left or declined, with dates.
--  * hr.view sees who joined. Amounts are shown and written only with pay.manage.
--  * Health cover keeps joined or not. A note about a person can't be stored there, in the page or in the table.
--  * Shares: a number and a date, as a record. Pension: the scheme and the day somebody joined; the provider and payroll decide who must join.
-- Somebody's rows go with their contracts: after leaving, on the same clock and holds. Previous hr_purge_contracts: 20270117010400.
-- Test: supabase/tests/hr_benefits_test.sql. Rollback: docs/rollback/2027-01-17-hr-pay.sql.
insert into private.hr_log_actions (action) values ('view_benefits'), ('save_benefit') on conflict do nothing;

create table private.hr_benefits (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  kind text not null check (kind in ('pension', 'health', 'life', 'shares', 'discount', 'meals', 'travel', 'other')),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  provider text check (char_length(provider) <= 120),
  about text check (char_length(about) <= 1000),
  who_for text check (char_length(who_for) <= 200),
  link text check (link ~ '^https://[^[:space:]<>"]+$' and char_length(link) <= 300),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz,
  unique (id, organisation_id),
  unique (id, kind)
);
create index hr_benefits_org_idx on private.hr_benefits (organisation_id);
create index hr_benefits_updated_by_idx on private.hr_benefits (updated_by);

create table private.hr_benefit_members (
  benefit_id uuid not null,
  membership_id uuid not null,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  kind text not null,
  state text not null check (state in ('offered', 'joined', 'left', 'declined')),
  on_date date not null,                                    -- the day of that state
  joined_on date,
  amount_pence integer check (amount_pence between 0 and 100000000),
  amount_every text check (amount_every in ('month', 'year')),
  shares integer check (shares between 1 and 1000000000),
  note text check (char_length(btrim(note)) between 2 and 300),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (benefit_id, membership_id),
  foreign key (benefit_id, organisation_id) references private.hr_benefits (id, organisation_id) on delete cascade,
  foreign key (benefit_id, kind) references private.hr_benefits (id, kind) on update cascade on delete cascade,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  check (num_nulls(amount_pence, amount_every) in (0, 2)),
  check (shares is null or kind = 'shares'),
  check (note is null or kind <> 'health')                  -- never a condition or a claim
);
create index hr_benefit_members_member_idx on private.hr_benefit_members (membership_id, organisation_id);
create index hr_benefit_members_benefit_idx on private.hr_benefit_members (benefit_id, organisation_id);
create index hr_benefit_members_kind_idx on private.hr_benefit_members (benefit_id, kind);
create index hr_benefit_members_org_idx on private.hr_benefit_members (organisation_id);
create index hr_benefit_members_updated_by_idx on private.hr_benefit_members (updated_by);

alter table private.hr_benefits enable row level security;
alter table private.hr_benefit_members enable row level security;
revoke all on private.hr_benefits, private.hr_benefit_members from public, anon, authenticated;

create function public.hr_benefits(p_org uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_pay boolean; v_out jsonb;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then raise exception 'You cannot see benefits.' using errcode = '42501'; end if;
  v_pay := private.hr_can(p_org, 'pay.manage');
  with reach as materialized (select x from private.rls_hr_people('hr.view') x), pay as materialized (select x from private.rls_hr_people('pay.manage') x where v_pay)
  select jsonb_build_object('can_edit', private.has_permission(p_org, 'locations.access_all'), 'can_see_amounts', v_pay,
    'benefits', coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'kind', b.kind, 'name', b.name, 'provider', b.provider, 'about', b.about, 'who_for', b.who_for, 'link', b.link, 'updated_at', b.updated_at, 'ended', b.ended_at is not null,
      'members', (select coalesce(jsonb_agg(jsonb_build_object('membership_id', x.membership_id, 'name', private.person_name(p.preferred_name, p.full_name), 'state', x.state, 'on_date', x.on_date, 'joined_on', x.joined_on, 'shares', x.shares, 'note', x.note)
                      || case when x.membership_id in (select pay.x from pay) then jsonb_build_object('amount_pence', x.amount_pence, 'amount_every', x.amount_every) else '{}'::jsonb end
                    order by lower(private.person_name(p.preferred_name, p.full_name)), x.membership_id), '[]')
                  from private.hr_benefit_members x join public.memberships m on m.id = x.membership_id left join public.profiles p on p.id = m.user_id
                  where x.benefit_id = b.id and x.membership_id in (select reach.x from reach))) order by b.ended_at is not null, lower(b.name), b.id), '[]')) into v_out
  from private.hr_benefits b where b.organisation_id = p_org;
  perform private.hr_log(p_org, null, 'view_benefits', null);
  return v_out;
end;
$$;

-- A new benefit (p_id null) or a changed one. For the whole business, so it needs every property.
create function public.hr_save_benefit(p_org uuid, p_id uuid, p_seen timestamptz, p_payload jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare b private.hr_benefits; v_id uuid; v_kind text := p_payload ->> 'kind';
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') or not private.has_permission(p_org, 'locations.access_all') then raise exception 'You cannot change benefits.' using errcode = '42501'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or v_kind is null or v_kind not in ('pension', 'health', 'life', 'shares', 'discount', 'meals', 'travel', 'other')
     or char_length(btrim(coalesce(p_payload ->> 'name', ''))) not between 2 and 120 or char_length(coalesce(p_payload ->> 'provider', '')) > 120 or char_length(coalesce(p_payload ->> 'about', '')) > 1000
     or char_length(coalesce(p_payload ->> 'who_for', '')) > 200 then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  if btrim(coalesce(p_payload ->> 'link', '')) !~ '^(https://[^[:space:]<>"]+)?$' or char_length(btrim(coalesce(p_payload ->> 'link', ''))) > 300 then raise exception 'A link starts with https://' using errcode = 'P0001'; end if;
  if p_id is null then
    insert into private.hr_benefits (organisation_id, kind, name, updated_by) values (p_org, v_kind, btrim(p_payload ->> 'name'), (select auth.uid())) returning id into v_id;
  else
    select * into b from private.hr_benefits where id = p_id and organisation_id = p_org for update;
    if b.id is null then raise exception 'Benefit not found.' using errcode = 'P0002'; end if;
    if b.updated_at is distinct from p_seen then raise exception 'Somebody else changed this in the meantime. Load the page again.' using errcode = 'P0001'; end if;
    if b.kind <> v_kind and exists (select 1 from private.hr_benefit_members x where x.benefit_id = b.id) then raise exception 'The kind can''t change once people are on the list. Add a new benefit.' using errcode = 'P0001'; end if;
    v_id := b.id;
  end if;
  update private.hr_benefits set kind = v_kind, name = btrim(p_payload ->> 'name'), provider = nullif(btrim(coalesce(p_payload ->> 'provider', '')), ''), about = nullif(btrim(coalesce(p_payload ->> 'about', '')), ''),
    who_for = nullif(btrim(coalesce(p_payload ->> 'who_for', '')), ''), link = nullif(btrim(coalesce(p_payload ->> 'link', '')), ''), updated_by = (select auth.uid()), updated_at = clock_timestamp(),
    ended_at = case when coalesce((p_payload ->> 'ended')::boolean, false) then coalesce(ended_at, now()) end where id = v_id;
  perform private.hr_log(p_org, null, 'save_benefit', jsonb_build_object('benefit_id', v_id));
  return v_id;
end;
$$;

-- p_payload: {state, on_date, shares, note, amount_pence, amount_every}. Amounts are left as they are when they are not sent, and need pay.manage.
create function public.hr_set_benefit_member(p_benefit uuid, p_membership uuid, p_payload jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare b private.hr_benefits; o private.hr_benefit_members; v_on date; v_state text := p_payload ->> 'state'; v_note text := nullif(btrim(coalesce(p_payload ->> 'note', '')), '');
begin
  select * into b from private.hr_benefits where id = p_benefit;
  if b.id is null or not private.is_org_member(b.organisation_id) then raise exception 'Benefit not found.' using errcode = 'P0002'; end if;
  if private.membership_org(p_membership) is distinct from b.organisation_id then raise exception 'Person not found.' using errcode = 'P0002'; end if;
  if not private.hr_can_person(p_membership, 'hr.view') then raise exception 'You cannot do this for this person.' using errcode = '42501'; end if;
  if p_payload ? 'amount_pence' and (not private.hr_can_person(p_membership, 'pay.manage') or private.my_membership(b.organisation_id) = p_membership) then
    raise exception 'You cannot change this amount.' using errcode = '42501';
  end if;
  begin v_on := (p_payload ->> 'on_date')::date; exception when others then v_on := null; end;
  if v_state is null or v_state not in ('offered', 'joined', 'left', 'declined') or v_on is null or v_on not between date '1980-01-01' and private.org_today(b.organisation_id) + 366
     or coalesce(p_payload ->> 'shares', '1') !~ '^[0-9]{1,9}$' or coalesce(p_payload ->> 'amount_pence', '0') !~ '^[0-9]{1,8}$' or char_length(v_note) not between 2 and 300 then
    raise exception 'Please check the details and try again.' using errcode = 'P0001';
  end if;
  if v_note is not null and b.kind = 'health' then raise exception 'Nothing is written about a person''s health cover, only whether they joined.' using errcode = 'P0001'; end if;
  perform 1 from public.memberships where id = p_membership for update;
  select * into o from private.hr_benefit_members where benefit_id = b.id and membership_id = p_membership;
  insert into private.hr_benefit_members (benefit_id, membership_id, organisation_id, kind, state, on_date, joined_on, shares, note, amount_pence, amount_every, updated_by)
  values (b.id, p_membership, b.organisation_id, b.kind, v_state, v_on, case v_state when 'joined' then v_on when 'left' then o.joined_on end, case when b.kind = 'shares' then nullif((p_payload ->> 'shares')::integer, 0) end, v_note,
    case when p_payload ? 'amount_pence' then (p_payload ->> 'amount_pence')::integer else o.amount_pence end,
    case when p_payload ? 'amount_pence' then case when p_payload ->> 'amount_pence' is null then null else coalesce(p_payload ->> 'amount_every', 'month') end else o.amount_every end, (select auth.uid()))
  on conflict (benefit_id, membership_id) do update set state = excluded.state, on_date = excluded.on_date, joined_on = excluded.joined_on, shares = excluded.shares, note = excluded.note,
    amount_pence = excluded.amount_pence, amount_every = excluded.amount_every, updated_by = excluded.updated_by, updated_at = clock_timestamp();
  perform private.hr_log(b.organisation_id, p_membership, 'save_benefit', jsonb_build_object('benefit_id', b.id));
end;
$$;

create function public.hr_my_benefits(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_mid uuid := private.my_membership(p_org);
begin
  if v_mid is null or not private.module_member(p_org, 'hr_pay') then raise exception 'You cannot see this.' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'kind', b.kind, 'name', b.name, 'provider', b.provider, 'about', b.about, 'who_for', b.who_for, 'link', b.link,
              'mine', case when x.membership_id is not null then jsonb_build_object('state', x.state, 'on_date', x.on_date, 'joined_on', x.joined_on, 'shares', x.shares, 'note', x.note, 'amount_pence', x.amount_pence, 'amount_every', x.amount_every) end)
            order by x.membership_id is null, lower(b.name), b.id), '[]')
          from private.hr_benefits b left join private.hr_benefit_members x on x.benefit_id = b.id and x.membership_id = v_mid
          where b.organisation_id = p_org and (b.ended_at is null or x.state = 'joined'));
end;
$$;

create function private.hr_purge_benefits(p_today date, p_limit integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  with gone as (
    delete from private.hr_benefit_members x using public.memberships m
    where m.id = x.membership_id and (m.ends_on is not null or m.deleted_at is not null)
      and coalesce(m.ends_on, (m.deleted_at at time zone 'Europe/London')::date) + make_interval(months => private.hr_keep_months(x.organisation_id, 'contracts')) < p_today
      and not private.hr_held(x.organisation_id, 'contracts', x.benefit_id, x.membership_id) returning 1)
  select count(*) into n from gone;
  return n;
end;
$$;
-- The rest of hr_purge_contracts is unchanged.
do $mig$
declare d text := pg_get_functiondef('private.hr_purge_contracts(date,integer)'::regprocedure); o constant text := 'return n + private.hr_purge_documents(''contracts'', p_today, p_limit)';
begin
  if (length(d) - length(replace(d, o, ''))) <> length(o) then raise exception 'hr_purge_contracts is not the expected version; nothing changed.'; end if;
  execute replace(d, o, o || ' + private.hr_purge_benefits(p_today, p_limit)');
end
$mig$;

revoke all on function private.hr_purge_benefits(date, integer) from public, anon, authenticated;
revoke all on function public.hr_benefits(uuid), public.hr_save_benefit(uuid, uuid, timestamptz, jsonb), public.hr_set_benefit_member(uuid, uuid, jsonb), public.hr_my_benefits(uuid) from public, anon;
grant execute on function public.hr_benefits(uuid), public.hr_save_benefit(uuid, uuid, timestamptz, jsonb), public.hr_set_benefit_member(uuid, uuid, jsonb), public.hr_my_benefits(uuid) to authenticated;
