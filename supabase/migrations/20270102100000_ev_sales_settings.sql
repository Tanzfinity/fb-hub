-- Taventra Hub · Events proposals and contracts 1/4: the business's details, price list and terms.
-- Plan: docs/superpowers/plans/2026-12-25-events-contracts.md. Tests: supabase/tests/events_contracts_test.sql (C1, C2, C4).
--  * public.ev_sales_settings: the name, address and VAT choices printed on a property's documents.
--  * public.ev_price_items: packages and extras, prices including VAT, with the VAT rate the manager chose.
--  * public.ev_terms_versions: the business's own terms. Each save is a new version; a version never changes.

create table public.ev_sales_settings (
  location_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  seller_name text not null check (char_length(seller_name) between 1 and 120),
  address text not null check (char_length(address) between 1 and 400),
  phone text not null check (phone ~ '^[0-9+() ]{5,30}$'),
  email text check (char_length(email) <= 200 and email ~ '^[^[:space:]@<>"]+@[^[:space:]@<>"]+\.[^[:space:]@<>"]+$'),
  vat_registered boolean not null default false,
  show_ex_vat boolean not null default false,
  privacy_url text check (char_length(privacy_url) <= 300 and privacy_url ~ '^https://[^\s/?#@]+\.[^\s@]+$'),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index ev_sales_settings_location_idx on public.ev_sales_settings (location_id, organisation_id);
create index ev_sales_settings_org_idx on public.ev_sales_settings (organisation_id);
create index ev_sales_settings_updated_by_idx on public.ev_sales_settings (updated_by);
create trigger ev_sales_settings_audit after insert or update on public.ev_sales_settings
  for each row execute function private.audit_row_change('organisation_id');

create table public.ev_price_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  name text not null check (char_length(name) between 1 and 120),
  note text check (char_length(note) <= 300),
  -- where the line goes on the function sheet
  section text not null check (section in ('timings', 'food', 'drinks', 'room', 'equipment', 'staffing', 'other')),
  per_person boolean not null,
  price_pence integer not null check (price_pence between 0 and 10000000),
  -- hundredths of a per cent (2000 is 20%); null: exempt, or no VAT. Chosen by the manager, never by Taventra
  vat_bp integer check (vat_bp between 0 and 10000),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index ev_price_items_location_idx on public.ev_price_items (location_id, organisation_id, name);
create index ev_price_items_org_idx on public.ev_price_items (organisation_id);
create index ev_price_items_updated_by_idx on public.ev_price_items (updated_by);
create trigger ev_price_items_audit after insert or update on public.ev_price_items
  for each row execute function private.audit_row_change('organisation_id');

create table public.ev_terms_versions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  version integer not null check (version >= 1),
  sections jsonb not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (location_id, version),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index ev_terms_versions_location_idx on public.ev_terms_versions (location_id, organisation_id);
create index ev_terms_versions_org_idx on public.ev_terms_versions (organisation_id);
create index ev_terms_versions_created_by_idx on public.ev_terms_versions (created_by);
create trigger ev_terms_versions_audit after insert on public.ev_terms_versions
  for each row execute function private.audit_row_change('organisation_id', 'sections');

-- Rows that stay as they were written. A column may only go from empty to filled, if it is named in the trigger, or
-- lose the name of a person whose account was deleted.
create function private.ev_keep_as_written()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  o jsonb := to_jsonb(old);
  n jsonb := to_jsonb(new);
  k text;
begin
  for k in select jsonb_object_keys(n) loop
    if n -> k is distinct from o -> k
       and not (k = any (tg_argv) and o -> k = 'null')
       and not (k like '%\_by' and n -> k = 'null') then
      raise exception 'This has been issued and cannot be changed.' using errcode = '42501';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function private.ev_keep_as_written() from public, anon, authenticated;
create trigger ev_terms_versions_fixed before update on public.ev_terms_versions
  for each row execute function private.ev_keep_as_written();

alter table public.ev_sales_settings enable row level security;
alter table public.ev_price_items enable row level security;
alter table public.ev_terms_versions enable row level security;
revoke all on public.ev_sales_settings, public.ev_price_items, public.ev_terms_versions from anon, authenticated;
grant select on public.ev_sales_settings, public.ev_price_items, public.ev_terms_versions to authenticated;
create policy "Events managers can view business details for documents"
  on public.ev_sales_settings for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and coalesce((organisation_id, location_id) in
                 (select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('events') k), false)
  );
create policy "Events managers can view the price list"
  on public.ev_price_items for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and coalesce((organisation_id, location_id) in
                 (select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('events') k), false)
  );
create policy "Events managers can view terms"
  on public.ev_terms_versions for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and coalesce((organisation_id, location_id) in
                 (select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('events') k), false)
  );

-- Reading what a form sent. Anything of the wrong kind, too long or out of range is refused with a plain reason.
create function private.ev_json_text(p jsonb, p_what text, p_max integer, p_lines boolean default false)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := nullif(btrim(replace(coalesce(p #>> '{}', ''), E'\r', ''), E' \n\t'), '');
begin
  if coalesce(jsonb_typeof(p), 'null') not in ('string', 'null') or char_length(v) > p_max
     or (case when p_lines then translate(v, E'\n\t', '') else v end) ~ '[[:cntrl:]]' then
    raise exception '% is not valid (up to % characters).', p_what, p_max using errcode = '22023';
  end if;
  return v;
end;
$$;
create function private.ev_json_int(p jsonb, p_what text, p_min integer, p_max integer)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
begin
  if coalesce(jsonb_typeof(p), 'null') = 'null' then
    return null;
  end if;
  if jsonb_typeof(p) <> 'number' or (p #>> '{}') !~ '^-?[0-9]{1,9}$' or (p #>> '{}')::integer not between p_min and p_max then
    raise exception '% is not valid.', p_what using errcode = '22023';
  end if;
  return (p #>> '{}')::integer;
end;
$$;
create function private.ev_json_date(p jsonb, p_what text)
returns date
language plpgsql
immutable
set search_path = ''
as $$
begin
  if coalesce(jsonb_typeof(p), 'null') = 'null' or p = '""' then
    return null;
  end if;
  if (p #>> '{}') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' then
    raise exception '% is not a date.', p_what using errcode = '22023';
  end if;
  return make_date(split_part(p #>> '{}', '-', 1)::integer, split_part(p #>> '{}', '-', 2)::integer, split_part(p #>> '{}', '-', 3)::integer);
exception when datetime_field_overflow then
  raise exception '% is not a date.', p_what using errcode = '22023';
end;
$$;
revoke all on function private.ev_json_text(jsonb, text, integer, boolean), private.ev_json_int(jsonb, text, integer, integer),
  private.ev_json_date(jsonb, text) from public, anon, authenticated;

create function public.ev_save_seller(p_org uuid, p_location uuid, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.ev_require_manage(p_org, p_location);
  insert into public.ev_sales_settings as s (location_id, organisation_id, seller_name, address, phone, email,
    vat_registered, show_ex_vat, privacy_url, updated_by)
  values (p_location, p_org, private.ev_json_text(p_payload -> 'name', 'The name', 120),
    private.ev_json_text(p_payload -> 'address', 'The address', 400, true), private.ev_json_text(p_payload -> 'phone', 'The phone number', 30),
    private.ev_json_text(p_payload -> 'email', 'The email address', 200),
    coalesce((p_payload ->> 'vat_registered')::boolean, false), coalesce((p_payload ->> 'show_ex_vat')::boolean, false),
    private.ev_json_text(p_payload -> 'privacy_url', 'The privacy notice link', 300), (select auth.uid()))
  on conflict (location_id) do update
    set seller_name = excluded.seller_name, address = excluded.address, phone = excluded.phone, email = excluded.email,
        vat_registered = excluded.vat_registered, show_ex_vat = excluded.show_ex_vat, privacy_url = excluded.privacy_url,
        updated_by = excluded.updated_by, updated_at = now();
exception
  when check_violation or not_null_violation or invalid_text_representation then
    raise exception 'Give the business name, the address and a phone number, and check the email address and links.' using errcode = '22023';
end;
$$;
revoke all on function public.ev_save_seller(uuid, uuid, jsonb) from public, anon;
grant execute on function public.ev_save_seller(uuid, uuid, jsonb) to authenticated;

create function public.ev_save_price(p_org uuid, p_location uuid, p_item uuid, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := p_item;
  v_name text := private.ev_json_text(p_payload -> 'name', 'The name', 120);
  v_note text := private.ev_json_text(p_payload -> 'note', 'The note', 300);
  v_price integer := private.ev_json_int(p_payload -> 'price_pence', 'The price', 0, 10000000);
  v_vat integer := private.ev_json_int(p_payload -> 'vat_bp', 'The VAT rate', 0, 10000);
begin
  perform private.ev_require_manage(p_org, p_location);
  if p_item is null then
    perform pg_advisory_xact_lock(hashtextextended('ev_price_items:' || p_location::text, 0));
    if (select count(*) from public.ev_price_items i where i.location_id = p_location and i.archived_at is null) >= 200 then
      raise exception 'A price list can have up to 200 items. Archive one first.' using errcode = 'P0001';
    end if;
    insert into public.ev_price_items (organisation_id, location_id, name, note, section, per_person, price_pence, vat_bp, updated_by)
    values (p_org, p_location, v_name, v_note, p_payload ->> 'section', (p_payload ->> 'per_person')::boolean, v_price, v_vat, (select auth.uid()))
    returning id into v_id;
  else
    update public.ev_price_items i set name = v_name, note = v_note, section = p_payload ->> 'section',
      per_person = (p_payload ->> 'per_person')::boolean, price_pence = v_price, vat_bp = v_vat, updated_by = (select auth.uid())
    where i.id = p_item and i.organisation_id = p_org and i.location_id = p_location;
    if not found then
      raise exception 'You cannot change this item.' using errcode = '42501';
    end if;
  end if;
  return v_id;
exception
  when check_violation or not_null_violation or invalid_text_representation then
    raise exception 'Give a name, a price, and whether it is per person.' using errcode = '22023';
end;
$$;
revoke all on function public.ev_save_price(uuid, uuid, uuid, jsonb) from public, anon;
grant execute on function public.ev_save_price(uuid, uuid, uuid, jsonb) to authenticated;

create function public.ev_archive_price(p_org uuid, p_item uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_location uuid;
begin
  select i.location_id into v_location from public.ev_price_items i where i.id = p_item and i.organisation_id = p_org;
  perform private.ev_require_manage(p_org, v_location);
  perform pg_advisory_xact_lock(hashtextextended('ev_price_items:' || v_location::text, 0));
  if not p_archived
     and (select count(*) from public.ev_price_items i where i.location_id = v_location and i.archived_at is null) >= 200 then
    raise exception 'A price list can have up to 200 items. Archive one first.' using errcode = 'P0001';
  end if;
  update public.ev_price_items set archived_at = case when p_archived then coalesce(archived_at, now()) end,
    updated_by = (select auth.uid())
  where id = p_item;
end;
$$;
revoke all on function public.ev_archive_price(uuid, uuid, boolean) from public, anon;
grant execute on function public.ev_archive_price(uuid, uuid, boolean) to authenticated;

-- [{heading, text}] in the business's own words. Returns the version now in use.
create function public.ev_save_terms(p_org uuid, p_location uuid, p_sections jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sections jsonb;
  v_last public.ev_terms_versions;
begin
  perform private.ev_require_manage(p_org, p_location);
  if jsonb_typeof(p_sections) is distinct from 'array' or jsonb_array_length(p_sections) not between 1 and 20 then
    raise exception 'Terms have 1 to 20 sections.' using errcode = '22023';
  end if;
  select jsonb_agg(jsonb_build_object('heading', private.ev_json_text(x.v -> 'heading', 'The heading', 120),
                                      'text', private.ev_json_text(x.v -> 'text', 'The text', 5000, true)) order by x.ord)
  into v_sections from jsonb_array_elements(p_sections) with ordinality x(v, ord);
  if exists (select 1 from jsonb_array_elements(v_sections) x where x ->> 'heading' is null or x ->> 'text' is null) then
    raise exception 'Every section needs a heading and some text.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ev_terms:' || p_location::text, 0));
  select * into v_last from public.ev_terms_versions v where v.location_id = p_location order by v.version desc limit 1;
  if v_last.sections is not distinct from v_sections then
    return v_last.version;
  end if;
  insert into public.ev_terms_versions (organisation_id, location_id, version, sections, created_by)
  values (p_org, p_location, coalesce(v_last.version, 0) + 1, v_sections, (select auth.uid()));
  return coalesce(v_last.version, 0) + 1;
end;
$$;
revoke all on function public.ev_save_terms(uuid, uuid, jsonb) from public, anon;
grant execute on function public.ev_save_terms(uuid, uuid, jsonb) to authenticated;
