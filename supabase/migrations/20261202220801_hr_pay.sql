-- F&B Hub · Stage I · HR & Pay (sensitive staff data)
--
-- Owner decisions (02/12/2026): collect less, tiered access, separate encrypted
-- and logged storage for sensitive fields, and two-step sign-in (MFA) for anyone
-- with HR access. Documents are not part of this stage.
--
-- Design:
--   * Sensitive data lives in the private schema (never exposed through the API),
--     so ordinary staff queries can never return it. RLS is on with no policies.
--   * Every read and write goes through SECURITY DEFINER functions here, which
--     check the module, the permission and, for anyone other than the person
--     themselves, that the session passed MFA (aal2).
--   * National Insurance numbers are also encrypted with a key held in Supabase
--     Vault and are only shown in full by hr_reveal_ni(), which is logged.
--   * Every view or change of someone else's details, pay or export is logged in
--     private.hr_access_log; people with audit.view (after MFA) can read it.
--   * Not stored, by design: bank details (the payroll provider holds them),
--     health or sickness information and other special category data.

insert into public.modules (key, name, description, category, depends_on, sort_order, status) values
  ('hr_pay', 'HR & Pay',
   'Personal details (encrypted National Insurance number), pay rates, labour cost and payroll export, behind two-step sign-in.',
   'people', '{staff}', 68, 'available')
on conflict (key) do nothing;

insert into public.permissions (key, module_key, description) values
  ('hr.view', 'hr_pay', 'See and update staff personal details (needs two-step sign-in)'),
  ('pay.manage', 'hr_pay', 'See and set pay rates, labour cost and payroll export (needs two-step sign-in)');

insert into public.role_templates (key, name, description, sort_order) values
  ('hr_payroll', 'HR & Payroll', 'Looks after staff records, pay rates and the payroll export. Needs two-step sign-in.', 28)
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select r.role_key, k.key
from (values
  ('owner', array['hr.view','pay.manage']),
  ('admin', array['hr.view','pay.manage']),
  ('hr_payroll', array['hr.view','pay.manage','people.view','staff.view','staff.manage','rota.view',
    'time.clock','audit.view','locations.access_all','departments.access_all'])
) as r(role_key, keys)
cross join lateral unnest(r.keys) as k(key)
where exists (select 1 from public.permissions p where p.key = k.key)
on conflict do nothing;

insert into public.roles (organisation_id, key, name, description, is_system)
select o.id, rt.key, rt.name, rt.description, true
from public.organisations o
cross join public.role_templates rt
where rt.key = 'hr_payroll'
on conflict (organisation_id, key) do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and (r.key = 'hr_payroll' or rtp.permission_key in ('hr.view', 'pay.manage'))
on conflict do nothing;

update public.business_templates
  set recommended_modules = array_append(recommended_modules, 'hr_pay')
  where not ('hr_pay' = any (recommended_modules));
insert into public.organisation_modules (organisation_id, module_key)
select o.id, 'hr_pay' from public.organisations o
on conflict do nothing;

-- The encryption key (random, generated here; it never appears in the repository) --
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'hr_field_key') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'base64'),
      'hr_field_key',
      'F&B Hub: encrypts National Insurance numbers (private.staff_personal)');
  end if;
end $$;

create or replace function private.hr_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select ds.decrypted_secret from vault.decrypted_secrets ds where ds.name = 'hr_field_key';
$$;
revoke all on function private.hr_key() from public, anon, authenticated;

-- Session checks ---------------------------------------------------------------------
create or replace function private.session_is_aal2()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2';
$$;

/** True when the caller may work with another person's HR data of this kind. */
create or replace function private.hr_can(org uuid, perm text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.module_member(org, 'hr_pay')
    and private.has_permission(org, perm)
    and private.session_is_aal2();
$$;

-- Tables (private schema: not reachable through the API) ----------------------------
create table private.staff_personal (
  membership_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  legal_name text check (legal_name is null or char_length(legal_name) between 2 and 120),
  date_of_birth date check (date_of_birth is null or date_of_birth >= date '1900-01-01'),
  ni_number_enc bytea,
  address_line1 text check (address_line1 is null or char_length(address_line1) <= 120),
  address_line2 text check (address_line2 is null or char_length(address_line2) <= 120),
  town text check (town is null or char_length(town) <= 80),
  postcode text check (postcode is null or postcode ~ '^[A-Z]{1,2}[0-9][A-Z0-9]? ?[0-9][A-Z]{2}$'),
  emergency_name text check (emergency_name is null or char_length(emergency_name) <= 120),
  emergency_relationship text check (emergency_relationship is null or char_length(emergency_relationship) <= 60),
  emergency_phone text check (emergency_phone is null or char_length(emergency_phone) <= 30),
  payroll_id text check (payroll_id is null or char_length(payroll_id) <= 40),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
create index staff_personal_org_idx on private.staff_personal (organisation_id);
alter table private.staff_personal enable row level security;
revoke all on private.staff_personal from public, anon, authenticated;
comment on table private.staff_personal is 'Sensitive personal details. Only reachable through the hr_* functions; NI number encrypted with the Vault key.';

create table private.pay_rates (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null,
  pay_type text not null check (pay_type in ('hourly', 'salary')),
  -- hourly: pence per hour; salary: pence per year.
  amount_pence int not null check (amount_pence > 0 and amount_pence <= 100000000),
  effective_from date not null,
  note text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now(),
  created_by uuid,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
create index pay_rates_member_idx on private.pay_rates (membership_id, effective_from desc, created_at desc);
create index pay_rates_org_idx on private.pay_rates (organisation_id);
alter table private.pay_rates enable row level security;
revoke all on private.pay_rates from public, anon, authenticated;
comment on table private.pay_rates is 'Pay history. Append-only: a change is a new row; the newest row for a date wins.';

create table private.hr_access_log (
  id bigint generated always as identity primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  actor_id uuid,
  membership_id uuid,
  action text not null check (action in
    ('view_details', 'reveal_ni', 'update_details', 'view_pay', 'set_pay', 'export_payroll', 'view_pay_list')),
  detail jsonb,
  created_at timestamptz not null default now()
);
create index hr_access_log_org_idx on private.hr_access_log (organisation_id, created_at desc);
alter table private.hr_access_log enable row level security;
revoke all on private.hr_access_log from public, anon, authenticated;

create or replace function private.hr_log(org uuid, member uuid, act text, info jsonb default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.hr_access_log (organisation_id, actor_id, membership_id, action, detail)
  values (org, (select auth.uid()), member, act, info);
$$;
revoke all on function private.hr_log(uuid, uuid, text, jsonb) from public, anon, authenticated;

-- Helpers --------------------------------------------------------------------------
create or replace function private.normalise_ni(raw text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare v text := upper(regexp_replace(coalesce(raw, ''), '\s', '', 'g'));
begin
  if v = '' then return null; end if;
  -- HMRC format: two letters, six digits, a suffix A–D; some prefixes are never issued.
  if v !~ '^[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z][0-9]{6}[A-D]$'
     or left(v, 2) in ('BG', 'GB', 'KN', 'NK', 'NT', 'TN', 'ZZ') then
    raise exception 'That National Insurance number does not look right (for example QQ 12 34 56 C).'
      using errcode = 'P0001';
  end if;
  return v;
end;
$$;

create or replace function private.mask_ni(ni text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when ni is null then null
    else '•• •• •• ' || substr(ni, 7, 2) || ' ' || substr(ni, 9, 1) end;
$$;

/** The organisation of an active membership, or null. */
create or replace function private.membership_org(member uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.organisation_id from public.memberships m where m.id = member;
$$;

/** The pay rate in force for a person on a date (newest entry wins). */
create or replace function private.rate_on(member uuid, on_date date)
returns private.pay_rates
language sql
stable
security definer
set search_path = ''
as $$
  select pr.* from private.pay_rates pr
  where pr.membership_id = member and pr.effective_from <= on_date
  order by pr.effective_from desc, pr.created_at desc
  limit 1;
$$;
revoke all on function private.rate_on(uuid, date) from public, anon, authenticated;

-- Personal details ------------------------------------------------------------------
create or replace function public.hr_get_personal(p_membership uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.membership_org(p_membership);
  v_self boolean;
  v_row private.staff_personal;
  v_ni text;
begin
  if v_org is null or not private.module_member(v_org, 'hr_pay') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_self := private.my_membership(v_org) = p_membership;
  if not v_self and not private.hr_can(v_org, 'hr.view') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  select * into v_row from private.staff_personal sp where sp.membership_id = p_membership;
  if v_row.ni_number_enc is not null then
    v_ni := extensions.pgp_sym_decrypt(v_row.ni_number_enc, private.hr_key());
  end if;
  if not v_self then
    perform private.hr_log(v_org, p_membership, 'view_details');
  end if;

  return jsonb_build_object(
    'legal_name', v_row.legal_name,
    'date_of_birth', v_row.date_of_birth,
    'ni_masked', private.mask_ni(v_ni),
    'address_line1', v_row.address_line1,
    'address_line2', v_row.address_line2,
    'town', v_row.town,
    'postcode', v_row.postcode,
    'emergency_name', v_row.emergency_name,
    'emergency_relationship', v_row.emergency_relationship,
    'emergency_phone', v_row.emergency_phone,
    'payroll_id', v_row.payroll_id,
    'updated_at', v_row.updated_at,
    'is_self', v_self);
end;
$$;

create or replace function public.hr_reveal_ni(p_membership uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.membership_org(p_membership);
  v_enc bytea;
begin
  if v_org is null or not private.module_member(v_org, 'hr_pay') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if private.my_membership(v_org) is distinct from p_membership and not private.hr_can(v_org, 'hr.view') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select sp.ni_number_enc into v_enc from private.staff_personal sp where sp.membership_id = p_membership;
  perform private.hr_log(v_org, p_membership, 'reveal_ni');
  if v_enc is null then return null; end if;
  return extensions.pgp_sym_decrypt(v_enc, private.hr_key());
end;
$$;

/**
 * Saves personal details. People may fill in their own (not the payroll ID);
 * HR (hr.view, after MFA) may change anyone's. p_ni: null keeps the stored
 * number, '' removes it, anything else replaces it.
 */
create or replace function public.hr_save_personal(p_membership uuid, p_details jsonb, p_ni text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.membership_org(p_membership);
  v_self boolean;
  v_hr boolean;
  v_ni text;
  v_postcode text := nullif(upper(btrim(coalesce(p_details ->> 'postcode', ''))), '');
  v_old private.staff_personal;
begin
  if v_org is null or not private.module_member(v_org, 'hr_pay') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_self := private.my_membership(v_org) = p_membership;
  v_hr := private.hr_can(v_org, 'hr.view');
  if not v_self and not v_hr then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_ni is not null and p_ni <> '' then
    v_ni := private.normalise_ni(p_ni);
  end if;
  if nullif(p_details ->> 'date_of_birth', '')::date > ((now() at time zone 'Europe/London')::date - interval '13 years') then
    raise exception 'Check the date of birth: staff must be at least 13.' using errcode = 'P0001';
  end if;
  if v_postcode is not null and v_postcode !~ '^[A-Z]{1,2}[0-9][A-Z0-9]? ?[0-9][A-Z]{2}$' then
    raise exception 'That postcode does not look right (for example SW1A 1AA).' using errcode = 'P0001';
  end if;

  select * into v_old from private.staff_personal sp where sp.membership_id = p_membership;

  insert into private.staff_personal as sp (
    membership_id, organisation_id, legal_name, date_of_birth, ni_number_enc,
    address_line1, address_line2, town, postcode,
    emergency_name, emergency_relationship, emergency_phone, payroll_id, updated_at, updated_by)
  values (
    p_membership, v_org,
    nullif(btrim(p_details ->> 'legal_name'), ''),
    nullif(p_details ->> 'date_of_birth', '')::date,
    case when p_ni is null then v_old.ni_number_enc
         when p_ni = '' then null
         else extensions.pgp_sym_encrypt(v_ni, private.hr_key()) end,
    nullif(btrim(p_details ->> 'address_line1'), ''),
    nullif(btrim(p_details ->> 'address_line2'), ''),
    nullif(btrim(p_details ->> 'town'), ''),
    v_postcode,
    nullif(btrim(p_details ->> 'emergency_name'), ''),
    nullif(btrim(p_details ->> 'emergency_relationship'), ''),
    nullif(btrim(p_details ->> 'emergency_phone'), ''),
    case when v_hr then nullif(btrim(p_details ->> 'payroll_id'), '') else v_old.payroll_id end,
    now(), (select auth.uid()))
  on conflict (membership_id) do update set
    legal_name = excluded.legal_name,
    date_of_birth = excluded.date_of_birth,
    ni_number_enc = excluded.ni_number_enc,
    address_line1 = excluded.address_line1,
    address_line2 = excluded.address_line2,
    town = excluded.town,
    postcode = excluded.postcode,
    emergency_name = excluded.emergency_name,
    emergency_relationship = excluded.emergency_relationship,
    emergency_phone = excluded.emergency_phone,
    payroll_id = excluded.payroll_id,
    updated_at = excluded.updated_at,
    updated_by = excluded.updated_by;

  -- Field names only: the log never holds the values themselves.
  perform private.hr_log(v_org, p_membership, 'update_details',
    jsonb_build_object('ni_changed', p_ni is not null, 'by_self', v_self));
end;
$$;

-- Pay -----------------------------------------------------------------------------
create or replace function public.pay_history(p_membership uuid)
returns table (id uuid, pay_type text, amount_pence int, effective_from date, note text, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.membership_org(p_membership);
  v_self boolean;
begin
  if v_org is null or not private.module_member(v_org, 'hr_pay') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_self := private.my_membership(v_org) = p_membership;
  if not v_self and not private.hr_can(v_org, 'pay.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not v_self then
    perform private.hr_log(v_org, p_membership, 'view_pay');
  end if;
  return query
    select pr.id, pr.pay_type, pr.amount_pence, pr.effective_from, pr.note, pr.created_at
    from private.pay_rates pr
    where pr.membership_id = p_membership
    order by pr.effective_from desc, pr.created_at desc;
end;
$$;

/** Everyone's pay in force today (pay.manage, after MFA). */
create or replace function public.pay_current(p_org uuid)
returns table (membership_id uuid, pay_type text, amount_pence int, effective_from date)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.hr_can(p_org, 'pay.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform private.hr_log(p_org, null, 'view_pay_list');
  return query
    select m.id, r.pay_type, r.amount_pence, r.effective_from
    from public.memberships m
    cross join lateral private.rate_on(m.id, (now() at time zone 'Europe/London')::date) r
    where m.organisation_id = p_org and m.status = 'active' and r.id is not null;
end;
$$;

create or replace function public.pay_set_rate(
  p_membership uuid, p_pay_type text, p_amount_pence int, p_effective_from date, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.membership_org(p_membership);
  v_id uuid;
begin
  if v_org is null or not private.hr_can(v_org, 'pay.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if private.my_membership(v_org) = p_membership then
    raise exception 'You cannot set your own pay. Ask another person with pay access.' using errcode = 'P0001';
  end if;
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from, note, created_by)
  values (v_org, p_membership, p_pay_type, p_amount_pence, p_effective_from,
          nullif(btrim(coalesce(p_note, '')), ''), (select auth.uid()))
  returning id into v_id;
  perform private.hr_log(v_org, p_membership, 'set_pay',
    jsonb_build_object('pay_type', p_pay_type, 'effective_from', p_effective_from));
  return v_id;
end;
$$;

/**
 * Payroll export: approved paid hours per person for a period (London dates),
 * with the hourly rate in force on each day. Salaried people are listed with
 * their hours and no gross figure. An estimate for the payroll provider; F&B Hub
 * does not run payroll.
 */
create or replace function public.payroll_export(p_org uuid, p_from date, p_to date, p_location uuid default null)
returns table (
  membership_id uuid, full_name text, payroll_id text, pay_type text,
  paid_minutes int, unapproved_entries int, rate_pence int, gross_pence bigint)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'time_attendance') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 62 then
    raise exception 'Choose a period of up to two months.' using errcode = 'P0001';
  end if;
  perform private.hr_log(p_org, null, 'export_payroll',
    jsonb_build_object('from', p_from, 'to', p_to, 'location', p_location));
  return query
  with entries as (
    select te.membership_id,
      (te.clock_in_at at time zone 'Europe/London')::date as work_date,
      te.status,
      greatest(0,
        round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins
    from public.time_entries te
    where te.organisation_id = p_org
      and te.clock_out_at is not null
      and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
      and (p_location is null or te.location_id = p_location)
  ),
  priced as (
    select e.*, r.pay_type as rtype, r.amount_pence as rate
    from entries e
    left join lateral private.rate_on(e.membership_id, e.work_date) r on true
  )
  select m.id,
    coalesce(p.full_name, '')::text,
    sp.payroll_id,
    max(pr.rtype),
    coalesce(sum(pr.mins) filter (where pr.status = 'approved'), 0)::int,
    count(*) filter (where pr.status <> 'approved')::int,
    max(pr.rate) filter (where pr.rtype = 'hourly'),
    coalesce(sum(round(pr.mins * pr.rate / 60.0)) filter (where pr.status = 'approved' and pr.rtype = 'hourly'), 0)::bigint
  from priced pr
  join public.memberships m on m.id = pr.membership_id
  join public.profiles p on p.id = m.user_id
  left join private.staff_personal sp on sp.membership_id = m.id
  group by m.id, p.full_name, sp.payroll_id
  order by p.full_name;
end;
$$;

/**
 * Estimated labour cost of the rota per day (hourly staff only), for one
 * property. Totals only, no per-person figures.
 */
create or replace function public.labour_cost(p_org uuid, p_location uuid, p_from date, p_to date)
returns table (work_date date, cost_pence bigint, costed_shifts int, uncosted_shifts int)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'rota') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 31 then
    raise exception 'Choose a period of up to a month.' using errcode = 'P0001';
  end if;
  return query
  with s as (
    select (sh.starts_at at time zone 'Europe/London')::date as d,
      greatest(0, round(extract(epoch from (sh.ends_at - sh.starts_at)) / 60)::int - sh.break_minutes) as mins,
      r.pay_type as rtype, r.amount_pence as rate
    from public.shifts sh
    left join lateral private.rate_on(sh.membership_id, (sh.starts_at at time zone 'Europe/London')::date) r on true
    where sh.organisation_id = p_org and sh.location_id = p_location and sh.membership_id is not null
      and (sh.starts_at at time zone 'Europe/London')::date between p_from and p_to
  )
  select s.d,
    coalesce(sum(round(s.mins * s.rate / 60.0)) filter (where s.rtype = 'hourly'), 0)::bigint,
    count(*) filter (where s.rtype = 'hourly')::int,
    count(*) filter (where s.rtype is distinct from 'hourly')::int
  from s group by s.d order by s.d;
end;
$$;

-- Access log -------------------------------------------------------------------------
create or replace function public.hr_access_log_list(p_org uuid, p_limit int default 100)
returns table (created_at timestamptz, actor_name text, member_name text, action text, detail jsonb)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.hr_can(p_org, 'audit.view') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return query
    select l.created_at, coalesce(ap.full_name, ''), coalesce(mp.full_name, ''), l.action, l.detail
    from private.hr_access_log l
    left join public.profiles ap on ap.id = l.actor_id
    left join public.memberships m on m.id = l.membership_id
    left join public.profiles mp on mp.id = m.user_id
    where l.organisation_id = p_org
    order by l.created_at desc
    limit least(greatest(p_limit, 1), 500);
end;
$$;

-- Grants -----------------------------------------------------------------------------
revoke all on function public.hr_get_personal(uuid) from public, anon;
revoke all on function public.hr_reveal_ni(uuid) from public, anon;
revoke all on function public.hr_save_personal(uuid, jsonb, text) from public, anon;
revoke all on function public.pay_history(uuid) from public, anon;
revoke all on function public.pay_current(uuid) from public, anon;
revoke all on function public.pay_set_rate(uuid, text, int, date, text) from public, anon;
revoke all on function public.payroll_export(uuid, date, date, uuid) from public, anon;
revoke all on function public.labour_cost(uuid, uuid, date, date) from public, anon;
revoke all on function public.hr_access_log_list(uuid, int) from public, anon;
grant execute on function public.hr_get_personal(uuid) to authenticated;
grant execute on function public.hr_reveal_ni(uuid) to authenticated;
grant execute on function public.hr_save_personal(uuid, jsonb, text) to authenticated;
grant execute on function public.pay_history(uuid) to authenticated;
grant execute on function public.pay_current(uuid) to authenticated;
grant execute on function public.pay_set_rate(uuid, text, int, date, text) to authenticated;
grant execute on function public.payroll_export(uuid, date, date, uuid) to authenticated;
grant execute on function public.labour_cost(uuid, uuid, date, date) to authenticated;
grant execute on function public.hr_access_log_list(uuid, int) to authenticated;
