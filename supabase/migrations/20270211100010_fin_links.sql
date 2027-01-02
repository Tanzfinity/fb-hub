-- Taventra Hub · Finance Part 5 (1/5): a company is connected to its accounting software.
-- Plan: docs/superpowers/plans/2026-12-31-finance-part-5-xero.md, tasks 1 and 3; faults of the first build: 2027-01-01-finance-part-5-rebuild-notes.md.
--
--  * Two systems, both switched off: xero, for real businesses only, and mock_xero, the practice one, for demos only. The table itself refuses the
--    other way round. Nothing here calls anybody: the Edge Function fin-accounts does, and it is not put live by this.
--  * private.fin_link_starts: one person's way to the sign-in page and back. The secret of the address is kept as a hash, works once, for 10 minutes,
--    and only for the person who began. What came back waits 30 minutes for the choice of the organisation.
--  * private.fin_links: one line for a company and the organisation it is joined to. One live line for a company, and one for an organisation of Xero in
--    the whole of Taventra Hub: whoever asks for it again is not told where it is. A practice organisation is the same in every demo.
--  * The key of a link is in the Vault and nowhere else; a practice link has none. It changes at every use, so one worker at a time may renew it, for
--    60 seconds. It goes when the link ends, when the line of the connection goes, when the business is archived or deleted, and when the person who
--    signed in is deleted (the business then signs in again). Triggers do that, so no way of ending forgets it. A suspended business keeps it, unused.
--  * A demo that is bought is a real business: its practice links end and nothing of the practice stays switched on.
--  * The general functions for connections (Settings) refuse these two systems: they ask neither Finance, the whole business nor two-step sign-in.
--  * private.fin_link_off() is the one answer to "is this switched on?": platform, system, practice, business archived, Finance, the business's own switch.
--    It is asked before a start, when somebody comes back, before every key and before every check.
--  * Ending asks for none of these: a business that has switched Finance off can still disconnect.
--  * Connect, choose, switch and end: finance.manage and integrations.manage, the whole business, two-step sign-in. Nothing here is an amount.
--  * In the example that visitors share nothing can be changed (private.shared_demo_read_only, and each function asks first).
-- One new scheduled job, 45 * * * * (UTC): a minute that no other job uses. It only clears away sign-ins that nobody finished.
-- Test: supabase/tests/fin_links_test.sql. Rollback: docs/rollback/2027-02-11-fin-links.sql.

insert into private.integration_providers (key, kind, is_mock, supports_webhooks, supports_sending, enabled) values
  ('xero', 'accounting', false, false, false, false),
  ('mock_xero', 'accounting', true, false, false, false)
on conflict (key) do nothing;

create table private.fin_links (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  company_id uuid not null,
  connection_id uuid references public.integration_connections (id) on delete set null,   -- none any more: removed in Settings, so the link has ended
  provider text not null check (provider in ('xero', 'mock_xero')),
  external_id text not null check (char_length(external_id) between 1 and 200),
  external_name text not null check (char_length(external_name) between 1 and 200),
  status text not null default 'connected' check (status in ('connected', 'sign_in_again', 'disconnected')),
  can_send boolean not null default false,
  reads_bank boolean not null default false,
  bills_in text not null default 'taventra' check (bills_in in ('taventra', 'provider')),
  use_figures text not null default 'ask' check (use_figures in ('ask', 'open_months')),
  scopes text[] not null default '{}',      -- what was allowed at the last sign-in: a new choice may need another one
  key_secret_id uuid,                       -- in the Vault; never given to anybody but the service role
  key_expires_at timestamptz,
  renewing_until timestamptz,
  renewing_by text,
  checks_on date,
  checks integer not null default 0 check (checks >= 0),
  checked_at timestamptz,
  lost_at timestamptz,
  connected_by uuid references public.profiles (id) on delete set null,
  connected_at timestamptz not null default now(),
  ended_by uuid references public.profiles (id) on delete set null,
  ended_at timestamptz,
  updated_at timestamptz not null default clock_timestamp(),      -- of what a person can change here; a new key is not a change
  foreign key (company_id, organisation_id) references private.fin_companies (id, organisation_id) on delete cascade,
  constraint fin_links_practice_has_no_key check (provider <> 'mock_xero' or key_secret_id is null),
  constraint fin_links_key_while_connected check (status = 'connected' or key_secret_id is null),
  constraint fin_links_ended check ((status = 'disconnected') = (ended_at is not null))
);
comment on table private.fin_links is 'A company and the organisation in its accounting software. The key is in the Vault only. Written by the fin_link_* functions.';
create unique index fin_links_company_live on private.fin_links (company_id) where status <> 'disconnected';
create unique index fin_links_external_live on private.fin_links (provider, external_id) where status <> 'disconnected' and provider <> 'mock_xero';
create unique index fin_links_practice_live on private.fin_links (organisation_id, external_id) where status <> 'disconnected' and provider = 'mock_xero';
create index fin_links_company_idx on private.fin_links (company_id, organisation_id);
create index fin_links_org_idx on private.fin_links (organisation_id);
create index fin_links_connection_idx on private.fin_links (connection_id);
create index fin_links_connected_by_idx on private.fin_links (connected_by);
create index fin_links_ended_by_idx on private.fin_links (ended_by);

create table private.fin_link_starts (
  id uuid primary key default gen_random_uuid(),
  state_hash text not null unique check (state_hash ~ '^[0-9a-f]{64}$'),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  company_id uuid not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null check (provider in ('xero', 'mock_xero')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes',
  used_at timestamptz,                      -- came back from the sign-in page
  found jsonb check (jsonb_typeof(found) = 'array'),      -- the organisations to choose from: id, name, currency
  scopes text[] not null default '{}',
  key_secret_id uuid,
  key_expires_at timestamptz,
  chosen_at timestamptz,
  foreign key (company_id, organisation_id) references private.fin_companies (id, organisation_id) on delete cascade,
  constraint fin_link_starts_practice_has_no_key check (provider <> 'mock_xero' or key_secret_id is null)
);
comment on table private.fin_link_starts is 'One person''s way to the sign-in page of the accounting software and back: once, 10 minutes, only the hash of the secret.';
create index fin_link_starts_company_idx on private.fin_link_starts (company_id, organisation_id);
create index fin_link_starts_org_idx on private.fin_link_starts (organisation_id);
create index fin_link_starts_user_idx on private.fin_link_starts (user_id);

alter table private.fin_links enable row level security;
alter table private.fin_link_starts enable row level security;
revoke all on private.fin_links, private.fin_link_starts from public, anon, authenticated, service_role;
create trigger aa_shared_demo before insert or update or delete on private.fin_links for each row execute function private.shared_demo_read_only();
create trigger aa_shared_demo before insert or update or delete on private.fin_link_starts for each row execute function private.shared_demo_read_only();

-- The practice system is for demos, and a demo uses nothing else.
create function private.tg_fin_link_side()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and current_setting('taventra.erasing_person', true) = 'on' and session_user <> 'authenticator' then return new; end if;
  if tg_op = 'INSERT' or (new.status = 'connected' and old.status <> 'connected') then
    if (new.provider = 'mock_xero') is distinct from (select o.is_demo from public.organisations o where o.id = new.organisation_id) then
      raise exception 'The practice system is for demos, and a demo can use nothing else.' using errcode = 'P0001', hint = 'demo_stays_inside';
    end if;
  end if;
  return new;
end;
$$;
create trigger fin_links_demo_or_real before insert or update on private.fin_links for each row execute function private.tg_fin_link_side();

-- What holds however a line changes: a deletion elsewhere (the connection, the person) changes it too.
create function private.tg_fin_link_rules()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- the key was given to the person who signed in: without them somebody signs in again
  if tg_op = 'UPDATE' and new.status = 'connected' and old.connected_by is not null and new.connected_by is null then
    new.status := 'sign_in_again'; new.lost_at := now();
  end if;
  if new.connection_id is null and new.status <> 'disconnected' then
    new.status := 'disconnected'; new.ended_at := now();
  end if;
  if new.status <> 'connected' then
    new.key_secret_id := null; new.key_expires_at := null; new.renewing_until := null; new.renewing_by := null;
  end if;
  return new;
end;
$$;
create trigger fin_links_rules before insert or update on private.fin_links for each row execute function private.tg_fin_link_rules();

-- A key that a line no longer names is deleted. On its way from the start to the link it is named by both.
create function private.tg_fin_link_key_gone()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets s where s.id = old.key_secret_id and not exists (select 1 from private.fin_links l where l.key_secret_id = old.key_secret_id);
  return null;
end;
$$;
create trigger fin_links_key_replaced after update on private.fin_links for each row when (old.key_secret_id is not null and old.key_secret_id is distinct from new.key_secret_id) execute function private.tg_fin_link_key_gone();
create trigger fin_links_key_deleted after delete on private.fin_links for each row when (old.key_secret_id is not null) execute function private.tg_fin_link_key_gone();
create trigger fin_link_starts_key_replaced after update on private.fin_link_starts for each row when (old.key_secret_id is not null and old.key_secret_id is distinct from new.key_secret_id) execute function private.tg_fin_link_key_gone();
create trigger fin_link_starts_key_deleted after delete on private.fin_link_starts for each row when (old.key_secret_id is not null) execute function private.tg_fin_link_key_gone();

-- Somebody is deleted from the business: the key they signed in with goes, and a sign-in that they had open. Afterwards the business signs in again.
create function private.tg_fin_link_member_gone()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.fin_link_starts s where s.organisation_id = old.organisation_id and s.user_id = old.user_id;
  update private.fin_links l set status = 'sign_in_again', lost_at = now(), updated_at = clock_timestamp()
  where l.organisation_id = old.organisation_id and l.connected_by = old.user_id and l.status = 'connected';
  return null;
end;
$$;
create trigger memberships_fin_links_left after update of deleted_at on public.memberships for each row when (new.deleted_at is not null and old.deleted_at is null) execute function private.tg_fin_link_member_gone();
create trigger memberships_fin_links_gone after delete on public.memberships for each row execute function private.tg_fin_link_member_gone();

-- A demo that is bought leaves the practice behind. A business that is archived keeps no key: if it comes back, it signs in again.
create function private.tg_fin_link_business()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.is_demo and not new.is_demo then
    delete from private.fin_link_starts s where s.organisation_id = new.id and s.provider = 'mock_xero';
    update private.fin_links l set status = 'disconnected', ended_at = now(), updated_at = clock_timestamp()
    where l.organisation_id = new.id and l.provider = 'mock_xero' and l.status <> 'disconnected';
    delete from public.integration_connections c where c.organisation_id = new.id and c.provider = 'mock_xero';
  end if;
  if new.archived_at is not null and old.archived_at is null then
    delete from private.fin_link_starts s where s.organisation_id = new.id;
    update private.fin_links l set status = 'sign_in_again', lost_at = now(), updated_at = clock_timestamp()
    where l.organisation_id = new.id and l.status = 'connected' and l.key_secret_id is not null;
  end if;
  return null;
end;
$$;
create trigger organisations_fin_links after update of is_demo, archived_at on public.organisations for each row
  when (old.is_demo and not new.is_demo or new.archived_at is not null and old.archived_at is null) execute function private.tg_fin_link_business();

-- Why nothing may be asked of this system for this business now; null: it may.
create function private.fin_link_off(p_org uuid, p_provider text)
returns text
language sql stable security definer set search_path = '' as $$
  select case
    when coalesce((select s.value from private.app_settings s where s.key = 'integrations_enabled'), 'off') <> 'on' then 'platform'
    when not exists (select 1 from private.integration_providers p where p.key = p_provider and p.enabled) then 'provider'
    when p_provider = 'mock_xero' and coalesce((select s.value from private.app_settings s where s.key = 'integrations_allow_mocks'), 'off') <> 'on' then 'practice'
    when not exists (select 1 from public.organisations o where o.id = p_org and o.archived_at is null and o.suspended_at is null and o.is_demo = (p_provider = 'mock_xero')) then 'closed'
    when not private.module_enabled(p_org, 'finance') then 'module'
    when exists (select 1 from public.integration_connections c where c.organisation_id = p_org and c.provider = p_provider and c.location_id is null
                   and (c.status = 'disabled' or c.status = 'configured' and exists (select 1 from private.fin_links l where l.connection_id = c.id and l.status <> 'disconnected'))) then 'business'
  end;
$$;
create function private.fin_link_off_words(p_off text, p_provider text)
returns text
language sql immutable set search_path = '' as $$
  select case p_off
    when 'platform' then 'Connections to other systems are switched off for Taventra Hub at the moment.'
    when 'provider' then case p_provider when 'mock_xero' then 'The practice Xero is not available yet.' else 'Connecting to Xero is not available yet.' end
    when 'practice' then 'Practice systems are switched off for Taventra Hub at the moment.'
    when 'module' then 'Finance is switched off for your business.'
    when 'business' then 'Connections to accounting software are switched off for your business. Switch them on first.'
    else 'This business can''t be connected at the moment.' end;
$$;
create function private.fin_link_check_on(p_org uuid, p_provider text)
returns void
language plpgsql stable security definer set search_path = '' as $$
declare v_off text := private.fin_link_off(p_org, p_provider);
begin
  if v_off is not null then raise exception '%', private.fin_link_off_words(v_off, p_provider) using errcode = '22023', hint = 'fin_link_off'; end if;
end;
$$;

-- Who may connect and disconnect. Finance can be switched off: every way in asks fin_link_off() as well, and ending doesn't.
create function private.fin_links_can(p_org uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_org is not null and private.is_org_member(p_org) and private.has_permission(p_org, 'finance.manage') and private.has_permission(p_org, 'integrations.manage')
    and private.fin_whole_business(p_org) and private.two_step_ok(p_org), false);
$$;
create function private.require_fin_links(p_org uuid)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.fin_links_can(p_org) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  if p_org = private.shared_demo() then
    raise exception 'This example business is shared by many visitors, so this can''t be changed here. Ask Taventra Hub for a demo of your own to try it.' using errcode = 'P0001', hint = 'shared_demo';
  end if;
end;
$$;
-- A live link of this business, held until the end of the transaction.
create function private.require_fin_link(p_org uuid, p_link uuid)
returns private.fin_links
language plpgsql security definer set search_path = '' as $$
declare l private.fin_links;
begin
  perform private.require_fin_links(p_org);
  select * into l from private.fin_links x where x.id = p_link and x.organisation_id = p_org for update;
  if l.id is null then raise exception 'That connection was not found.' using errcode = '22023'; end if;
  return l;
end;
$$;

-- Connecting --------------------------------------------------------------------------------------------------------------------------------------

-- The secret for the address of the sign-in page. Given once; only its hash stays.
create function public.fin_link_start(p_org uuid, p_company uuid, p_provider text)
returns text
language plpgsql security definer set search_path = '' as $$
declare v_state text := encode(extensions.gen_random_bytes(32), 'hex'); v_demo boolean;
begin
  perform private.require_fin_links(p_org);
  if p_provider is null or p_provider not in ('xero', 'mock_xero') then raise exception 'Choose the accounting software from the list.' using errcode = '22023'; end if;
  select o.is_demo into v_demo from public.organisations o where o.id = p_org;
  if v_demo and p_provider <> 'mock_xero' then raise exception 'A demo can only use the practice Xero.' using errcode = '22023'; end if;
  if not v_demo and p_provider = 'mock_xero' then raise exception 'The practice Xero is only for demos.' using errcode = '22023'; end if;
  perform private.fin_link_check_on(p_org, p_provider);
  if not exists (select 1 from private.fin_companies c where c.id = p_company and c.organisation_id = p_org and c.archived_at is null) then
    raise exception 'That company was not found.' using errcode = '22023';
  end if;
  insert into private.fin_link_starts (state_hash, organisation_id, company_id, user_id, provider)
  values (encode(extensions.digest(v_state, 'sha256'), 'hex'), p_org, p_company, (select auth.uid()), p_provider);
  return v_state;
end;
$$;

-- Somebody comes back from the sign-in page. Null: no such start, or another person's. With "why", there is nothing to exchange: over (used or older
-- than 10 minutes), or the switch that is off. The slug is where they go; they were there when they began.
create function public.fin_link_exchange(p_state text, p_user uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s private.fin_link_starts; v_slug text; v_why text;
begin
  select * into s from private.fin_link_starts x where x.state_hash = encode(extensions.digest(coalesce(p_state, ''), 'sha256'), 'hex') for update;
  if s.id is null or p_user is null or s.user_id <> p_user then return null; end if;
  select o.slug into v_slug from public.organisations o join public.memberships m on m.organisation_id = o.id where o.id = s.organisation_id and m.user_id = p_user and m.status = 'active';
  if v_slug is null then return null; end if;
  if s.used_at is not null or s.expires_at <= now() then return jsonb_build_object('slug', v_slug, 'why', 'over'); end if;
  update private.fin_link_starts x set used_at = now() where x.id = s.id;
  v_why := private.fin_link_off(s.organisation_id, s.provider);
  if v_why is not null then return jsonb_build_object('slug', v_slug, 'why', v_why); end if;
  -- the choices say which permissions were asked for; null: the first time
  return jsonb_build_object('slug', v_slug, 'start', s.id, 'provider', s.provider, 'options', (
    select jsonb_build_object('can_send', l.can_send, 'reads_bank', l.reads_bank, 'bills_in', l.bills_in) from private.fin_links l where l.company_id = s.company_id and l.status <> 'disconnected'));
end;
$$;

-- The key and the organisations that came with it, until one is chosen.
create function public.fin_link_keep_start(p_start uuid, p_key text, p_key_expires_at timestamptz, p_scopes text[], p_found jsonb)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare s private.fin_link_starts; v_found jsonb; v_secret uuid;
begin
  select * into s from private.fin_link_starts x where x.id = p_start for update;
  if s.id is null or s.used_at is null or s.used_at < now() - interval '10 minutes' or s.found is not null then return false; end if;
  if (p_key is null) <> (s.provider = 'mock_xero') or (p_key is not null and p_key_expires_at is null) then raise exception 'A practice system has no key, and every other one has.' using errcode = '22023'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', left(f.name, 200), 'currency', f.currency) order by f.name, f.id), '[]') into v_found
  from jsonb_to_recordset(p_found) f(id text, name text, currency text) where char_length(f.id) between 1 and 200 and f.name <> '';
  if p_key is not null then v_secret := vault.create_secret(p_key, 'fin_link_' || gen_random_uuid(), 'Taventra Hub: key of a company''s accounting software'); end if;
  update private.fin_link_starts x set found = v_found, scopes = coalesce(p_scopes, '{}'), key_secret_id = v_secret, key_expires_at = p_key_expires_at where x.id = s.id;
  return true;
end;
$$;

-- The person's own sign-in that waits for a choice.
create function private.fin_link_waiting_start(p_org uuid, p_start uuid)
returns private.fin_link_starts
language plpgsql security definer set search_path = '' as $$
declare s private.fin_link_starts;
begin
  perform private.require_fin_links(p_org);
  select * into s from private.fin_link_starts x where x.id = p_start and x.organisation_id = p_org and x.user_id = (select auth.uid()) for update;
  if s.chosen_at is not null then raise exception 'An organisation has been chosen already with this sign-in.' using errcode = '22023', hint = 'fin_link_chosen'; end if;
  if s.id is null or s.found is null or s.used_at < now() - interval '30 minutes' then
    raise exception 'This sign-in is over. Connect again.' using errcode = '22023', hint = 'fin_link_over';
  end if;
  return s;
end;
$$;
create function public.fin_link_found(p_org uuid, p_start uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s private.fin_link_starts := private.fin_link_waiting_start(p_org, p_start);      -- asks who it is: private.require_fin_links
begin
  return (select jsonb_build_object('company', c.name, 'provider', s.provider, 'organisations', s.found) from private.fin_companies c where c.id = s.company_id);
end;
$$;

create function public.fin_link_choose(p_org uuid, p_start uuid, p_external_id text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare s private.fin_link_starts; f record; l private.fin_links; v_connection uuid; v_me uuid := (select auth.uid());
begin
  perform private.require_fin_links(p_org);
  perform private.fin_lock(p_org);
  s := private.fin_link_waiting_start(p_org, p_start);
  perform private.fin_link_check_on(p_org, s.provider);
  if not exists (select 1 from private.fin_companies c where c.id = s.company_id and c.archived_at is null) then raise exception 'That company was not found.' using errcode = '22023'; end if;
  select x.* into f from jsonb_to_recordset(s.found) x(id text, name text, currency text) where x.id = p_external_id;
  if f.id is null then raise exception 'Choose an organisation from the list.' using errcode = '22023'; end if;
  if f.currency is distinct from 'GBP' then
    raise exception '% keeps its accounts in %. Taventra Hub works in pounds only, so it can''t be connected.', f.name, coalesce(f.currency, 'another currency') using errcode = '22023';
  end if;
  select * into l from private.fin_links x where x.company_id = s.company_id and x.status <> 'disconnected' for update;
  if l.id is not null and l.external_id <> f.id then
    raise exception 'This company is connected to %. Disconnect that first, or choose it again.', l.external_name using errcode = '22023';
  end if;
  if l.id is not null then
    update private.fin_links x set status = 'connected', external_name = f.name, scopes = s.scopes, key_secret_id = s.key_secret_id, key_expires_at = s.key_expires_at, renewing_until = null, renewing_by = null,
      lost_at = null, connected_by = v_me, connected_at = now(), updated_at = clock_timestamp() where x.id = l.id;
    perform private.fin_audit(p_org, 'update', 'fin_links', l.id, array['signed_in_again']);
  else
    insert into public.integration_connections (organisation_id, provider, kind, status, created_by) values (p_org, s.provider, 'accounting', 'active', v_me) on conflict do nothing;
    update public.integration_connections c set status = 'active' where c.organisation_id = p_org and c.provider = s.provider and c.location_id is null and c.status = 'configured';
    select c.id into strict v_connection from public.integration_connections c where c.organisation_id = p_org and c.provider = s.provider and c.location_id is null;
    begin
      insert into private.fin_links (organisation_id, company_id, connection_id, provider, external_id, external_name, scopes, key_secret_id, key_expires_at, connected_by)
      values (p_org, s.company_id, v_connection, s.provider, f.id, f.name, s.scopes, s.key_secret_id, s.key_expires_at, v_me) returning * into l;
    exception when unique_violation then
      -- here or in another business: the same words
      raise exception 'This organisation is already connected to Taventra Hub. It has to be disconnected there before it can be connected here.' using errcode = '22023';
    end;
    perform private.fin_audit(p_org, 'insert', 'fin_links', l.id, array['connected']);
  end if;
  update private.fin_link_starts x set chosen_at = now(), key_secret_id = null, key_expires_at = null, found = '[]' where x.id = s.id;
  return l.id;
end;
$$;

-- Reading and changing ---------------------------------------------------------------------------------------------------------------------------

create function private.fin_link_checks_a_day() returns integer language sql immutable set search_path = '' as $$ select 20; $$;

-- Every company and what it is joined to. No amount, and nothing about a key.
create function public.fin_links(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_manage boolean := private.fin_links_can(p_org); v_provider text; v_today date;
begin
  if not v_manage and not coalesce(private.fin_can(p_org, 'finance.manage') and private.fin_whole_business(p_org), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  select case when o.is_demo then 'mock_xero' else 'xero' end into v_provider from public.organisations o where o.id = p_org;
  v_today := private.org_today(p_org);
  return jsonb_build_object(
    'provider', v_provider, 'off', private.fin_link_off(p_org, v_provider),
    'may_manage', v_manage and p_org is distinct from private.shared_demo(), 'shared_demo', p_org is not distinct from private.shared_demo(),
    -- null: nothing has been connected yet
    'switched_on', (select c.status in ('active', 'error') from public.integration_connections c where c.organisation_id = p_org and c.provider = v_provider and c.location_id is null),
    'companies', (
      select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'archived', c.archived_at is not null, 'link', case when l.id is not null then jsonb_build_object(
               'id', l.id, 'provider', l.provider, 'external_name', l.external_name, 'status', l.status, 'can_send', l.can_send, 'reads_bank', l.reads_bank, 'bills_in', l.bills_in, 'use_figures', l.use_figures,
               'scopes', l.scopes, 'connected_at', l.connected_at, 'connected_by', private.person_name(p.preferred_name, p.full_name), 'checked_at', l.checked_at, 'lost_at', l.lost_at,
               'checks_left', private.fin_link_checks_a_day() - case when l.checks_on = v_today then l.checks else 0 end, 'seen', l.updated_at::text) end) order by c.created_at, c.name, c.id), '[]')
      from private.fin_companies c left join private.fin_links l on l.company_id = c.id and l.status <> 'disconnected' left join public.profiles p on p.id = l.connected_by
      where c.organisation_id = p_org and (c.archived_at is null or l.id is not null)));
end;
$$;

create function public.fin_link_options(p_org uuid, p_link uuid, p_seen text, p_options jsonb)
returns text
language plpgsql security definer set search_path = '' as $$
declare l private.fin_links := private.require_fin_link(p_org, p_link); o jsonb := p_options; v_bad boolean;
begin
  perform private.fin_link_check_on(p_org, l.provider);
  if l.status = 'disconnected' then raise exception 'That connection was not found.' using errcode = '22023'; end if;
  if jsonb_typeof(o) is distinct from 'object' then v_bad := true;
  else
    select count(*) = 0 or bool_or(not case when x.key in ('can_send', 'reads_bank') then jsonb_typeof(x.value) = 'boolean'
      when x.key = 'bills_in' then x.value in ('"taventra"', '"provider"') when x.key = 'use_figures' then x.value in ('"ask"', '"open_months"') else false end) into v_bad from jsonb_each(o) x;
  end if;
  if v_bad then raise exception 'Choose from the list.' using errcode = '22023'; end if;
  if l.updated_at::text is distinct from p_seen then raise exception 'This has changed since you opened the page. Look at it again.' using errcode = '22023'; end if;
  update private.fin_links x set can_send = coalesce((o ->> 'can_send')::boolean, x.can_send), reads_bank = coalesce((o ->> 'reads_bank')::boolean, x.reads_bank), bills_in = coalesce(o ->> 'bills_in', x.bills_in),
    use_figures = coalesce(o ->> 'use_figures', x.use_figures), updated_at = clock_timestamp() where x.id = l.id returning * into l;
  perform private.fin_audit(p_org, 'update', 'fin_links', l.id, array(select k from jsonb_object_keys(o) k order by k));
  return l.updated_at::text;
end;
$$;

-- The business's own switch, for all its companies. Off: nothing is asked of the accounting software.
create function public.fin_links_switch(p_org uuid, p_on boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform private.require_fin_links(p_org);
  if p_on is null then raise exception 'Choose on or off.' using errcode = '22023'; end if;
  update public.integration_connections c set status = case when p_on then 'active' else 'disabled' end
  from public.organisations o where o.id = p_org and c.organisation_id = o.id and c.location_id is null and c.provider = case when o.is_demo then 'mock_xero' else 'xero' end returning c.id into v_id;
  if v_id is null then raise exception 'Nothing is connected yet.' using errcode = '22023'; end if;
  perform private.fin_audit(p_org, 'update', 'fin_links', v_id, array[case when p_on then 'switched_on' else 'switched_off' end]);
end;
$$;

-- "Check now": counted here, asked by the Edge Function afterwards. How many are left today.
create function public.fin_link_check(p_org uuid, p_link uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare l private.fin_links := private.require_fin_link(p_org, p_link); v_today date := private.org_today(p_org); v_most constant integer := private.fin_link_checks_a_day();
begin
  perform private.fin_link_check_on(p_org, l.provider);
  if l.status = 'disconnected' then raise exception 'That connection was not found.' using errcode = '22023'; end if;
  if l.status = 'sign_in_again' then raise exception 'Sign in again first. Until then there is nothing to check.' using errcode = '22023'; end if;
  if l.checks_on = v_today and l.checks >= v_most then
    raise exception 'This connection has been checked % times today, which is the most for one day. You can check it again tomorrow.', v_most using errcode = '22023', hint = 'fin_link_checks';
  end if;
  update private.fin_links x set checks_on = v_today, checks = case when x.checks_on = v_today then x.checks else 0 end + 1 where x.id = l.id returning * into l;
  return v_most - l.checks;
end;
$$;

-- May this person end it, and is there something to tell the other side? Asked before the Edge Function takes the key for the last time.
create function public.fin_link_may_end(p_org uuid, p_link uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare l private.fin_links := private.require_fin_link(p_org, p_link);
begin
  return l.status <> 'disconnected';
end;
$$;
-- Twice is once. The key goes with the status (private.tg_fin_link_rules); figures and matches stay.
create function public.fin_link_end(p_org uuid, p_link uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare l private.fin_links := private.require_fin_link(p_org, p_link);
begin
  if l.status = 'disconnected' then return; end if;
  update private.fin_links x set status = 'disconnected', ended_at = now(), ended_by = (select auth.uid()), updated_at = clock_timestamp() where x.id = l.id;
  perform private.fin_audit(p_org, 'delete', 'fin_links', l.id, array['disconnected']);
end;
$$;

-- The key, for the Edge Function only --------------------------------------------------------------------------------------------------------------

-- ready: use it. renew: use it to renew, within 60 seconds, and hand the new one in. wait: another worker is renewing; ask again in a moment.
-- sign_in_again and off: there is none. p_rejected: the other side has refused a key that looked good.
create function public.fin_link_take_key(p_link uuid, p_worker text, p_rejected boolean default false)
returns table (state text, key text, must_renew boolean, provider text, external_id text)
language plpgsql security definer set search_path = '' as $$
declare l private.fin_links; v_state text; v_key text;
begin
  if coalesce(char_length(p_worker), 0) not between 1 and 200 then raise exception 'A worker has a name.' using errcode = '22023'; end if;
  select * into l from private.fin_links x where x.id = p_link for update;
  if l.id is null then return; end if;
  v_state := case
    when l.status = 'disconnected' or private.fin_link_off(l.organisation_id, l.provider) is not null or exists (select 1 from private.fin_companies c where c.id = l.company_id and c.archived_at is not null) then 'off'
    when l.status = 'sign_in_again' then 'sign_in_again'
    when l.provider = 'mock_xero' then 'ready'
    when not coalesce(p_rejected, false) and l.key_expires_at > now() + interval '1 minute' then 'ready'
    when l.renewing_until > now() and l.renewing_by is distinct from p_worker then 'wait'
    else 'renew' end;
  if v_state = 'renew' then update private.fin_links x set renewing_until = now() + interval '60 seconds', renewing_by = p_worker where x.id = l.id; end if;
  if v_state in ('ready', 'renew') then select d.decrypted_secret into v_key from vault.decrypted_secrets d where d.id = l.key_secret_id; end if;
  return query select v_state, v_key, v_state = 'renew', l.provider, l.external_id;
end;
$$;

-- Only from the worker that was given the renewal; a link that has ended meanwhile takes nothing.
create function public.fin_link_keep_key(p_link uuid, p_worker text, p_key text, p_expires_at timestamptz)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare l private.fin_links;
begin
  if coalesce(p_key, '') = '' or p_expires_at is null then raise exception 'There is no new key.' using errcode = '22023'; end if;
  select * into l from private.fin_links x where x.id = p_link for update;
  if l.id is null or l.status <> 'connected' or l.key_secret_id is null or l.renewing_by is distinct from p_worker then return false; end if;
  perform vault.update_secret(l.key_secret_id, p_key);
  update private.fin_links x set key_expires_at = p_expires_at, renewing_until = null, renewing_by = null where x.id = l.id;
  return true;
end;
$$;

-- The other side no longer knows us: removed there, or the key is dead. p_key says which one was refused, so an old answer never ends a new sign-in.
create function public.fin_link_lost(p_link uuid, p_key text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare l private.fin_links;
begin
  select * into l from private.fin_links x where x.id = p_link for update;
  if l.id is null or l.status <> 'connected' or p_key is distinct from (select d.decrypted_secret from vault.decrypted_secrets d where d.id = l.key_secret_id) then return false; end if;
  update private.fin_links x set status = 'sign_in_again', lost_at = now(), updated_at = clock_timestamp() where x.id = l.id;
  perform private.fin_audit(l.organisation_id, 'update', 'fin_links', l.id, array['sign_in_again']);
  return true;
end;
$$;

create function public.fin_link_checked(p_link uuid, p_name text)
returns boolean
language sql security definer set search_path = '' as $$
  with u as (update private.fin_links x set checked_at = now(), external_name = coalesce(left(nullif(btrim(p_name), ''), 200), x.external_name) where x.id = p_link and x.status = 'connected' returning 1)
  select exists (select 1 from u);
$$;

-- Sign-ins that nobody finished, with the keys that came with them.
create function private.fin_link_tidy()
returns void
language sql security definer set search_path = '' as $$
  delete from private.fin_link_starts s
  where (s.chosen_at is null and s.used_at < now() - interval '30 minutes') or s.created_at < now() - interval '1 day';
$$;
select cron.schedule('fin-link-tidy', '45 * * * *', 'select private.fin_link_tidy()');

-- My work: "Sign in to Xero again", for those who can, and only while it can be done -------------------------------------------------------------------
do $p$
declare s text; v text;
begin
  s := pg_get_functiondef('private.finance_attention(uuid)'::regprocedure);
  v := replace(s, E'  if v_adds then\n', $q$  if private.fin_links_can(p_org) then
    return query
    select 'accounts_sign_in', 2, 'Sign in to ' || case l.provider when 'mock_xero' then 'the practice Xero' else 'Xero' end || ' again for ' || c.name, null::text, l.lost_at, '/finance/setup/accounts', l.id, null::uuid
    from private.fin_links l join private.fin_companies c on c.id = l.company_id
    where l.organisation_id = p_org and l.status = 'sign_in_again' and c.archived_at is null and private.fin_link_off(p_org, l.provider) is null;
  end if;
  if v_adds then
$q$);
  if v = s then raise exception 'finance_attention has changed: read it again.'; end if;
  execute v;
  s := pg_get_functiondef('private.action_items_for(uuid,text[])'::regprocedure);
  v := replace(s, $q$array['bill_to_approve', 'bill_question']::text[]$q$, $q$array['bill_to_approve', 'bill_question', 'accounts_sign_in']::text[]$q$);
  if v = s then raise exception 'action_items_for has changed: read it again.'; end if;
  execute v;
  s := pg_get_functiondef('private.action_kind_departments()'::regprocedure);
  v := replace(s, $q$    ('bill_question',                array['mine']),
$q$, $q$    ('bill_question',                array['mine']),
    ('accounts_sign_in',             array['mine']),
$q$);
  if v = s then raise exception 'action_kind_departments has changed: read it again.'; end if;
  execute v;
end $p$;

-- The general functions for connections: these two belong to Finance ----------------------------------------------------------------------------------
do $p$
declare s text; v text;
begin
  -- every one that changes a connection asks this first; who may not manage it is told that, and nothing of this
  s := pg_get_functiondef('private.require_integration_connection(uuid)'::regprocedure);
  v := replace(s, E'  return v;\n', $q$  if v.provider in ('xero', 'mock_xero') then
    raise exception 'This connection is managed in Finance: Settings, then Xero.' using errcode = 'P0001', hint = 'fin_link_finance';
  end if;
  return v;
$q$);
  if v = s then raise exception 'require_integration_connection has changed: read it again.'; end if;
  execute v;
  s := pg_get_functiondef('public.integration_save_connection(uuid,uuid,text,jsonb)'::regprocedure);
  v := replace(s, E'  if v_kind is null then\n', $q$  if p_provider in ('xero', 'mock_xero') then
    raise exception 'This connection is managed in Finance: Settings, then Xero.' using errcode = 'P0001', hint = 'fin_link_finance';
  end if;
  if v_kind is null then
$q$);
  if v = s then raise exception 'integration_save_connection has changed: read it again.'; end if;
  execute v;
end $p$;

-- by name: public.fin_link_bill (a bill and its delivery) is not one of these
revoke all on function private.tg_fin_link_side(), private.tg_fin_link_rules(), private.tg_fin_link_key_gone(), private.tg_fin_link_member_gone(), private.tg_fin_link_business(), private.fin_link_off(uuid, text), private.fin_link_off_words(text, text),
  private.fin_link_check_on(uuid, text), private.fin_links_can(uuid), private.require_fin_links(uuid), private.require_fin_link(uuid, uuid), private.fin_link_waiting_start(uuid, uuid), private.fin_link_checks_a_day(),
  private.fin_link_tidy() from public, anon, authenticated, service_role;
revoke all on function public.fin_link_start(uuid, uuid, text), public.fin_link_found(uuid, uuid), public.fin_link_choose(uuid, uuid, text), public.fin_links(uuid), public.fin_link_options(uuid, uuid, text, jsonb),
  public.fin_links_switch(uuid, boolean), public.fin_link_check(uuid, uuid), public.fin_link_may_end(uuid, uuid), public.fin_link_end(uuid, uuid) from public, anon, service_role;
grant execute on function public.fin_link_start(uuid, uuid, text), public.fin_link_found(uuid, uuid), public.fin_link_choose(uuid, uuid, text), public.fin_links(uuid), public.fin_link_options(uuid, uuid, text, jsonb),
  public.fin_links_switch(uuid, boolean), public.fin_link_check(uuid, uuid), public.fin_link_may_end(uuid, uuid), public.fin_link_end(uuid, uuid) to authenticated;
revoke all on function public.fin_link_exchange(text, uuid), public.fin_link_keep_start(uuid, text, timestamptz, text[], jsonb), public.fin_link_take_key(uuid, text, boolean),
  public.fin_link_keep_key(uuid, text, text, timestamptz), public.fin_link_lost(uuid, text), public.fin_link_checked(uuid, text) from public, anon, authenticated;
grant execute on function public.fin_link_exchange(text, uuid), public.fin_link_keep_start(uuid, text, timestamptz, text[], jsonb), public.fin_link_take_key(uuid, text, boolean),
  public.fin_link_keep_key(uuid, text, text, timestamptz), public.fin_link_lost(uuid, text), public.fin_link_checked(uuid, text) to service_role;
