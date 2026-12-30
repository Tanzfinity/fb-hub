-- Taventra Hub · Finance Part 4 (6/8): who approves bills, up to what amount, and the other choices about bills.
-- Plan: docs/superpowers/plans/2026-12-29-finance-part-4-bills.md, task 6.
--
--  * Every business chooses for itself. Until it does: no bill needs approval; the Owner can approve any amount, and nobody else can.
--  * A limit belongs to a role, and works only with finance.approve_bills and at the person's own properties. The Owner has no limit:
--    otherwise a business could lock itself out.
--  * Nobody sets a limit above their own, their own role's included, or makes bills up to more than that need no approval. Turning
--    approval off, or starting it later, needs a person who can approve any amount: it lets every bill through.
--  * Approval starts today or later, so it never touches a bill that is in already.
--  * The audit log says who changed which choice and when, without the amounts.
-- Test: supabase/tests/fin_bill_limits_test.sql

insert into public.permissions (key, module_key, description) values
  ('finance.approve_bills', 'finance', 'Approve bills, up to the limit of the role in Bills set-up')
on conflict (key) do nothing;
insert into public.role_template_permissions (role_key, permission_key)
select k, 'finance.approve_bills' from unnest(array['owner', 'admin', 'general_manager']) k
on conflict do nothing;
insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key = 'finance.approve_bills'
on conflict do nothing;

create table private.fin_bill_settings (
  organisation_id uuid primary key references public.organisations (id) on delete cascade,
  approve_from date,                                                             -- empty: no bill needs approval
  small_pence bigint check (small_pence between 1 and 100000000000),             -- with VAT, up to and with this amount
  needs_photo boolean not null default true,
  ask_over_pence bigint not null default 0 check (ask_over_pence between 0 and 100000000),
  remind_days integer not null default 14 check (remind_days between 1 and 60),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index fin_bill_settings_updated_by_idx on private.fin_bill_settings (updated_by);
create table private.fin_bill_limits (
  role_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  max_pence bigint check (max_pence between 1 and 100000000000),                 -- with VAT; empty: any amount
  foreign key (role_id, organisation_id) references public.roles (id, organisation_id) on delete cascade
);
create index fin_bill_limits_role_idx on private.fin_bill_limits (role_id, organisation_id);
create index fin_bill_limits_org_idx on private.fin_bill_limits (organisation_id);
alter table private.fin_bill_settings enable row level security;
alter table private.fin_bill_limits enable row level security;
revoke all on private.fin_bill_settings, private.fin_bill_limits from public, anon, authenticated, service_role;

create function private.fin_bill_settings_of(p_org uuid)
returns private.fin_bill_settings
language plpgsql stable security definer set search_path = '' as $$
declare s private.fin_bill_settings;
begin
  select * into s from private.fin_bill_settings x where x.organisation_id = p_org;
  if not found then
    s.organisation_id := p_org; s.needs_photo := true; s.ask_over_pence := 0; s.remind_days := 14;
  end if;
  return s;
end;
$$;

create function private.fin_role_limit(p_role uuid)
returns table (allowed boolean, max_pence bigint, fixed boolean)
language sql stable security definer set search_path = '' as $$
  select coalesce(o.is_owner or l.role_id is not null, false), case when not o.is_owner then l.max_pence end, coalesce(o.is_owner, false)
  from (select 1) one
  left join lateral (select r.is_system and r.key = 'owner' as is_owner from public.roles r where r.id = p_role) o on true
  left join private.fin_bill_limits l on l.role_id = p_role;
$$;

/* What one person may approve at one property (empty: a bill of the business itself). max_pence empty: any amount. */
create function private.fin_bill_limit(p_org uuid, p_location uuid, p_user uuid)
returns table (allowed boolean, max_pence bigint)
language sql stable security definer set search_path = '' as $$
  select coalesce(x.allowed, false), x.max_pence
  from (select 1) one
  left join lateral (
    select q.allowed, q.max_pence from public.memberships m cross join lateral private.fin_role_limit(m.role_id) q
    where m.organisation_id = p_org and m.user_id = p_user and q.allowed
      and p_user in (select private.fin_people_who(p_org, p_location, array['finance.approve_bills']))) x on true;
$$;

create function public.fin_bill_setup(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me record;
begin
  perform private.require_finance(p_org, 'finance.manage', null);
  select * into me from private.fin_bill_limit(p_org, null, (select auth.uid()));
  return jsonb_build_object(
    'settings', to_jsonb(private.fin_bill_settings_of(p_org)) - array['organisation_id', 'updated_by', 'updated_at'],
    'mine', jsonb_build_object('allowed', me.allowed, 'max_pence', me.max_pence),
    'roles', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'allowed', q.allowed, 'max_pence', q.max_pence, 'fixed', q.fixed)
                                        order by q.fixed desc, r.is_system desc, r.created_at, r.name), '[]')
              from public.roles r cross join lateral private.fin_role_limit(r.id) q
              where r.organisation_id = p_org and r.archived_at is null
                and exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission_key = 'finance.approve_bills')),
    'senders', (select coalesce(jsonb_agg(r.name order by r.is_system desc, r.created_at, r.name), '[]') from public.roles r
                where r.organisation_id = p_org and r.archived_at is null
                  and exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission_key = 'finance.send_bill')));
end;
$$;

/* p: any of approve_from, small_pence, needs_photo, ask_over_pence, remind_days, and limits [{role_id, allowed, max_pence}]. */
create function public.fin_save_bill_setup(p_org uuid, p jsonb)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  o private.fin_bill_settings; n private.fin_bill_settings;
  me record; l record; q record;
  v_from date;
  v_fields text[];
begin
  perform private.require_finance(p_org, 'finance.manage', null);
  if jsonb_typeof(p) is distinct from 'object'
     or exists (select 1 from jsonb_object_keys(p) k where k <> all (array['approve_from', 'small_pence', 'needs_photo', 'ask_over_pence', 'remind_days', 'limits']))
     or (p ? 'limits' and jsonb_typeof(p -> 'limits') is distinct from 'array') then
    raise exception 'Those settings are not valid.' using errcode = '22023';
  end if;
  perform private.fin_lock(p_org);
  -- read after the lock: somebody else may just have changed it
  select * into me from private.fin_bill_limit(p_org, null, (select auth.uid()));
  insert into private.fin_bill_settings (organisation_id) values (p_org) on conflict do nothing;
  select * into o from private.fin_bill_settings x where x.organisation_id = p_org for update;

  v_from := case when p ? 'approve_from' then (p ->> 'approve_from')::date else o.approve_from end;
  if v_from is distinct from o.approve_from then
    perform private.fin_check_day(v_from);
    if v_from < private.org_today(p_org) then
      raise exception 'Choose today or a later day. Bills that are in already stay as they are.' using errcode = '22023';
    end if;
    if v_from > private.org_today(p_org) + 366 then
      raise exception 'That date is too far away. Check the year.' using errcode = '22023';
    end if;
    if o.approve_from is not null and (v_from is null or v_from > o.approve_from) and not (me.allowed and me.max_pence is null) then
      raise exception 'Only somebody who can approve any amount can turn approval off, or start it later.' using errcode = '22023';
    end if;
  end if;
  begin
    update private.fin_bill_settings x set
      approve_from = v_from,
      small_pence = case when p ? 'small_pence' then (p ->> 'small_pence')::bigint else x.small_pence end,
      needs_photo = case when p ? 'needs_photo' then (p ->> 'needs_photo')::boolean else x.needs_photo end,
      ask_over_pence = case when p ? 'ask_over_pence' then (p ->> 'ask_over_pence')::bigint else x.ask_over_pence end,
      remind_days = case when p ? 'remind_days' then (p ->> 'remind_days')::integer else x.remind_days end,
      updated_by = (select auth.uid()), updated_at = now()
    where x.organisation_id = p_org returning * into n;
  exception
    when check_violation or not_null_violation or data_exception then
      raise exception 'Those settings are not valid.' using errcode = '22023';
  end;
  if n.small_pence > coalesce(o.small_pence, 0) and not (me.allowed and (me.max_pence is null or me.max_pence >= n.small_pence)) then
    raise exception 'You can''t let bills through without approval above your own limit.' using errcode = '22023';
  end if;
  select array_agg(k order by k) into v_fields from unnest(array['approve_from', 'small_pence', 'needs_photo', 'ask_over_pence', 'remind_days']) k where to_jsonb(o) -> k is distinct from to_jsonb(n) -> k;
  if v_fields is not null then perform private.fin_audit(p_org, 'update', 'fin_bill_settings', null, v_fields); end if;

  begin
    for l in select (e ->> 'role_id')::uuid as id, (e ->> 'allowed')::boolean as allowed, (e ->> 'max_pence')::bigint as max_pence
             from jsonb_array_elements(coalesce(p -> 'limits', '[]')) e order by 1 loop
      if l.id is null or l.allowed is null or not exists (
           select 1 from public.roles r where r.id = l.id and r.organisation_id = p_org and r.archived_at is null
             and exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission_key = 'finance.approve_bills')) then
        raise exception 'That role can''t approve bills. Change that in Roles first.' using errcode = '22023';
      end if;
      select * into q from private.fin_role_limit(l.id);
      if q.fixed then
        if l.allowed and l.max_pence is null then continue; end if;
        raise exception 'The Owner can always approve any amount.' using errcode = '22023';
      end if;
      if q.allowed = l.allowed and (not l.allowed or q.max_pence is not distinct from l.max_pence) then continue; end if;
      -- more than it was, and more than the person's own
      if l.allowed and (not q.allowed or (q.max_pence is not null and (l.max_pence is null or l.max_pence > q.max_pence)))
         and not (me.allowed and (me.max_pence is null or coalesce(l.max_pence <= me.max_pence, false))) then
        raise exception 'You can''t set a limit above your own.' using errcode = '22023';
      end if;
      if l.allowed then
        insert into private.fin_bill_limits (role_id, organisation_id, max_pence) values (l.id, p_org, l.max_pence)
        on conflict (role_id) do update set max_pence = excluded.max_pence;
      else
        delete from private.fin_bill_limits x where x.role_id = l.id;
      end if;
      perform private.fin_audit(p_org, 'update', 'fin_bill_limits', l.id, array['limit']);
    end loop;
  exception
    when check_violation or data_exception then
      if sqlstate = '22023' then raise; end if;
      raise exception 'Those limits are not valid.' using errcode = '22023';
  end;
exception
  when data_exception then
    if sqlstate = '22023' then raise; end if;
    raise exception 'Those settings are not valid.' using errcode = '22023';
end;
$$;

-- Where the bills page needs two of the choices: whether a delivery has waited too long, and from what difference on to ask.
do $p$
declare s text; v text;
begin
  s := pg_get_functiondef('public.fin_open_deliveries(uuid, uuid, text)'::regprocedure);
  v := replace(s, 'min(u.at) as at, sum(u.lines)', 'min(u.at) as at, (min(u.at) at time zone ''Europe/London'')::date < private.org_today(p_org) - (private.fin_bill_settings_of(p_org)).remind_days as waits, sum(u.lines)');
  if v = s then raise exception 'fin_open_deliveries has changed: read it again.'; end if;
  execute v;
  s := pg_get_functiondef('public.fin_bill(uuid, uuid)'::regprocedure);
  v := replace(s, 'jsonb_build_object(''seen'', b.updated_at::text,', 'jsonb_build_object(''seen'', b.updated_at::text, ''ask_over_pence'', (private.fin_bill_settings_of(p_org)).ask_over_pence,');
  if v = s then raise exception 'fin_bill has changed: read it again.'; end if;
  execute v;
end $p$;

revoke all on function private.fin_bill_settings_of(uuid), private.fin_role_limit(uuid), private.fin_bill_limit(uuid, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.fin_bill_setup(uuid), public.fin_save_bill_setup(uuid, jsonb) from public, anon;
grant execute on function public.fin_bill_setup(uuid), public.fin_save_bill_setup(uuid, jsonb) to authenticated;
