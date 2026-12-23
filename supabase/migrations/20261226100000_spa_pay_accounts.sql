-- Taventra Hub · Spa online payments 1/4: Stripe accounts and what to ask guests for (owner approved 23/12/2026).
-- Plan: docs/superpowers/plans/2026-12-23-spa-online-payments.md. Tests: supabase/tests/spa_pay_test.sql (P1–P4).
--  * public.spa_pay_accounts: the business's own Stripe account for a spa. Its id is not a secret; no key is kept here.
--  * spa_settings gains what a guest is asked for: nothing (the start), a card guarantee, a deposit or full payment.
--  * spa.charge: the right to charge a guest's card or refund it. Owners and general managers.
--  * The spa-pay Edge Function is the only code that talks to Stripe. It is started with a ticket: used once, within
--    two minutes, made only for someone with spa.manage at that spa.

insert into public.permissions (key, module_key, description) values
  ('spa.charge', 'spa', 'Charge a guest''s card for a late cancellation or no-show, and give refunds')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
values ('owner', 'spa.charge'), ('general_manager', 'spa.charge')
on conflict do nothing;

-- Existing businesses: the same two standard roles, where the business still lets them run the spa.
insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, 'spa.charge'
from public.roles r
join public.role_permissions p on p.role_id = r.id and p.permission_key = 'spa.manage'
where r.is_system and r.key in ('owner', 'general_manager')
on conflict do nothing;

create table public.spa_pay_accounts (
  location_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  stripe_account text not null unique check (stripe_account ~ '^acct_[A-Za-z0-9]{6,60}$'),
  -- Stripe has finished its checks and the business can take card payments
  charges_enabled boolean not null default false,
  livemode boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
comment on table public.spa_pay_accounts is
  'The business''s own Stripe account for a spa. Written only by the spa-pay Edge Function through spa_pay_account_*.';
create index spa_pay_accounts_location_org_idx on public.spa_pay_accounts (location_id, organisation_id);
create index spa_pay_accounts_org_idx on public.spa_pay_accounts (organisation_id);
create trigger spa_pay_accounts_audit after insert or update or delete on public.spa_pay_accounts
  for each row execute function private.audit_row_change('organisation_id');

alter table public.spa_pay_accounts enable row level security;
revoke all on public.spa_pay_accounts from anon, authenticated;
grant select on public.spa_pay_accounts to authenticated;
create policy "Spa managers can view spa_pay_accounts at their properties"
  on public.spa_pay_accounts for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('spa')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('spa.manage')), false)
    and coalesce((organisation_id, location_id) in (select x.organisation_id, x.location_id from private.rls_spa_locations() x), false)
  );

alter table public.spa_settings
  add column online_pay text not null default 'none' check (online_pay in ('none', 'guarantee', 'deposit', 'full')),
  add column online_deposit_percent integer not null default 25 check (online_deposit_percent between 1 and 100),
  add column online_fee_percent integer not null default 50 check (online_fee_percent between 0 and 50),
  -- null until a manager has chosen: the screen then suggests a card guarantee
  add column online_pay_set_at timestamptz,
  add constraint spa_settings_guarantee_fee check (online_pay <> 'guarantee' or online_fee_percent > 0);

create table private.spa_pay_tickets (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  used_at timestamptz
);
create index spa_pay_tickets_org_idx on private.spa_pay_tickets (organisation_id);
create index spa_pay_tickets_location_idx on private.spa_pay_tickets (location_id);
create index spa_pay_tickets_created_by_idx on private.spa_pay_tickets (created_by);
alter table private.spa_pay_tickets enable row level security;
revoke all on private.spa_pay_tickets from public, anon, authenticated;

create function public.spa_save_pay(p_org uuid, p_location uuid, p_mode text, p_deposit_percent integer, p_fee_percent integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.spa_require_manage(p_org, p_location);
  if coalesce(p_mode, '') not in ('none', 'guarantee', 'deposit', 'full') then
    raise exception 'Choose what to ask guests for.' using errcode = '22023';
  end if;
  if p_deposit_percent is null or p_deposit_percent not between 1 and 100 then
    raise exception 'The deposit is 1 to 100%% of the price.' using errcode = '22023';
  end if;
  if p_fee_percent is null or p_fee_percent not between 0 and 50 then
    raise exception 'The fee is 0 to 50%% of the price.' using errcode = '22023';
  end if;
  if p_mode = 'guarantee' and p_fee_percent = 0 then
    raise exception 'A card guarantee needs a fee of at least 1%%.' using errcode = '22023';
  end if;
  if p_mode <> 'none' and not exists (select 1 from public.spa_pay_accounts a
       where a.location_id = p_location and a.organisation_id = p_org and a.charges_enabled) then
    raise exception 'Connect Stripe first, and finish its checks.' using errcode = '22023';
  end if;
  insert into public.spa_settings as s (location_id, organisation_id, online_pay, online_deposit_percent, online_fee_percent,
    online_pay_set_at, updated_by)
  values (p_location, p_org, p_mode, p_deposit_percent, p_fee_percent, now(), (select auth.uid()))
  on conflict (location_id) do update
    set online_pay = excluded.online_pay, online_deposit_percent = excluded.online_deposit_percent,
        online_fee_percent = excluded.online_fee_percent, online_pay_set_at = excluded.online_pay_set_at,
        updated_by = excluded.updated_by, updated_at = now();
end;
$$;
revoke all on function public.spa_save_pay(uuid, uuid, text, integer, integer) from public, anon;
grant execute on function public.spa_save_pay(uuid, uuid, text, integer, integer) to authenticated;

create function public.spa_pay_connect_begin(p_org uuid, p_location uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.spa_require_manage(p_org, p_location);
  delete from private.spa_pay_tickets t where t.created_at < now() - interval '1 day';
  insert into private.spa_pay_tickets (organisation_id, location_id, created_by)
  values (p_org, p_location, (select auth.uid())) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.spa_pay_connect_begin(uuid, uuid) from public, anon;
grant execute on function public.spa_pay_connect_begin(uuid, uuid) to authenticated;

-- For the spa-pay Edge Function (service role) only ------------------------------------------------------------------

create function public.spa_pay_connect_claim(p_ticket uuid)
returns table (organisation_id uuid, location_id uuid, business_name text, stripe_account text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_org uuid;
  v_loc uuid;
begin
  update private.spa_pay_tickets t set used_at = now()
  where t.id = p_ticket and t.used_at is null and t.created_at > now() - interval '2 minutes'
    and private.module_enabled(t.organisation_id, 'spa')
  returning t.organisation_id, t.location_id into v_org, v_loc;
  if v_org is null then
    return;
  end if;
  return query
    select o.id, v_loc, o.name::text, a.stripe_account
    from public.organisations o left join public.spa_pay_accounts a on a.location_id = v_loc
    where o.id = v_org;
end;
$$;

-- Keeps the first account a spa was given, and says which one that is.
create function public.spa_pay_account_save(p_location uuid, p_account text, p_charges_enabled boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account text;
begin
  insert into public.spa_pay_accounts (location_id, organisation_id, stripe_account, charges_enabled)
  select l.id, l.organisation_id, p_account, p_charges_enabled from public.locations l where l.id = p_location
  on conflict (location_id) do nothing;
  select a.stripe_account into v_account from public.spa_pay_accounts a where a.location_id = p_location;
  return v_account;
end;
$$;

-- True when the account is one of ours. Null: the business has disconnected it from Taventra, so it can connect again.
create function public.spa_pay_account_state(p_account text, p_charges_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_charges_enabled is null then
    delete from public.spa_pay_accounts a where a.stripe_account = p_account;
    return found;
  end if;
  update public.spa_pay_accounts a set charges_enabled = p_charges_enabled, updated_at = now()
  where a.stripe_account = p_account and a.charges_enabled is distinct from p_charges_enabled;
  return exists (select 1 from public.spa_pay_accounts a where a.stripe_account = p_account);
end;
$$;

revoke all on function public.spa_pay_connect_claim(uuid) from public, anon, authenticated;
revoke all on function public.spa_pay_account_save(uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.spa_pay_account_state(text, boolean) from public, anon, authenticated;
grant execute on function public.spa_pay_connect_claim(uuid) to service_role;
grant execute on function public.spa_pay_account_save(uuid, text, boolean) to service_role;
grant execute on function public.spa_pay_account_state(text, boolean) to service_role;
