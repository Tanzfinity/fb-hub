-- Taventra Hub · What may be sent to a company that HR works with, and what may come in (plan "HR: the 7 pillars", task 23).
--
--  * private.hr_partner_shape: the one layout, the same for every company of a kind. Each field has a class: needed (nothing works
--    without it), ordinary or sensitive. There is no field for a bank account and the table refuses one.
--  * private.hr_partner_choices: who allowed or stopped which field, and when. Never changed or deleted; the newest line counts.
--    A connection has its own choices, and so have the files a person makes by hand (for_files).
--  * private.hr_partner_allowed() is the only answer to "may this leave?". A field counts only when somebody allowed it here, as the
--    class it has today. So a field added to the layout later, a needed one too, stays here until somebody allows it.
--  * To change a choice: integrations.manage, and hr.view or pay.manage, whichever the field belongs to, with two-step sign-in; and
--    every property, unless the connection is for one property. Fields are allowed one at a time, except the needed ones together.
--  * Somebody with integrations.manage alone sees the connection in Settings, and nothing here.
-- Test: supabase/tests/hr_partners_test.sql. Rollback: docs/rollback/2027-01-17-hr-connections.sql.
insert into private.hr_log_actions (action) values
  ('partner_fields'), ('partner_send'), ('partner_file'), ('partner_file_in'), ('partner_accept'), ('partner_disconnect'), ('view_partner_inbox') on conflict do nothing;

create table private.hr_partner_shape (
  kind text not null check (kind in ('payroll', 'pension', 'job_board', 'applicant_system', 'health_scheme')),
  dir text not null check (dir in ('out', 'in')),
  key text not null check (key ~ '^[a-z][a-z_]{1,30}$' and key !~ '(bank|account|sort_?code|iban|swift|bic|card)'),
  pos integer not null,
  class text not null check (class in ('needed', 'ordinary', 'sensitive')),
  needs text not null check (needs in ('hr.view', 'pay.manage', 'hr.hire')),      -- whose field it is
  type text not null check (type in ('text', 'date', 'minutes', 'pence', 'days', 'word')),
  primary key (kind, dir, key)
);
comment on table private.hr_partner_shape is
  'The one layout for companies that HR works with. Changed only by migrations, together with SHAPE_VERSION in src/core/integrations/hr/shape.ts. Never a bank field.';
insert into private.hr_partner_shape (kind, dir, pos, key, class, needs, type) values
  ('payroll', 'out', 1, 'person_ref', 'needed', 'pay.manage', 'text'),
  ('payroll', 'out', 2, 'name', 'needed', 'pay.manage', 'text'),
  ('payroll', 'out', 3, 'payroll_number', 'needed', 'pay.manage', 'text'),
  ('payroll', 'out', 4, 'start_on', 'ordinary', 'pay.manage', 'date'),
  ('payroll', 'out', 5, 'end_on', 'ordinary', 'pay.manage', 'date'),
  ('payroll', 'out', 6, 'worked_minutes', 'ordinary', 'pay.manage', 'minutes'),
  ('payroll', 'out', 7, 'holiday_minutes', 'ordinary', 'pay.manage', 'minutes'),
  ('payroll', 'out', 8, 'bonus_pence', 'ordinary', 'pay.manage', 'pence'),
  ('payroll', 'out', 9, 'tips_pence', 'ordinary', 'pay.manage', 'pence'),
  ('payroll', 'out', 10, 'sick_days', 'sensitive', 'pay.manage', 'days'),
  ('payroll', 'out', 11, 'ni_number', 'sensitive', 'hr.view', 'text'),
  ('payroll', 'out', 12, 'home_address', 'sensitive', 'hr.view', 'text'),
  ('payroll', 'out', 13, 'birth_on', 'sensitive', 'hr.view', 'date'),
  ('payroll', 'in', 1, 'person_ref', 'needed', 'pay.manage', 'text'),
  ('payroll', 'in', 2, 'result', 'needed', 'pay.manage', 'word'),
  ('payroll', 'in', 3, 'reason', 'needed', 'pay.manage', 'word'),
  ('payroll', 'in', 4, 'pay_slip_on', 'ordinary', 'pay.manage', 'date'),
  ('pension', 'out', 1, 'person_ref', 'needed', 'pay.manage', 'text'),
  ('pension', 'out', 2, 'name', 'needed', 'pay.manage', 'text'),
  ('pension', 'out', 3, 'start_on', 'ordinary', 'pay.manage', 'date'),
  ('pension', 'out', 4, 'pay_pence', 'ordinary', 'pay.manage', 'pence'),
  ('pension', 'out', 5, 'holiday_pay_pence', 'ordinary', 'pay.manage', 'pence'),
  ('pension', 'out', 6, 'bonus_pence', 'ordinary', 'pay.manage', 'pence'),
  ('pension', 'out', 7, 'birth_on', 'sensitive', 'hr.view', 'date'),
  ('pension', 'in', 1, 'person_ref', 'needed', 'hr.view', 'text'),
  ('pension', 'in', 2, 'state', 'needed', 'hr.view', 'word'),
  ('pension', 'in', 3, 'state_on', 'needed', 'hr.view', 'date'),
  ('health_scheme', 'out', 1, 'person_ref', 'needed', 'hr.view', 'text'),
  ('health_scheme', 'out', 2, 'name', 'needed', 'hr.view', 'text'),
  ('health_scheme', 'out', 3, 'joined_on', 'needed', 'hr.view', 'date'),
  ('health_scheme', 'out', 4, 'left_on', 'needed', 'hr.view', 'date'),
  ('health_scheme', 'in', 1, 'person_ref', 'needed', 'hr.view', 'text'),
  ('health_scheme', 'in', 2, 'state', 'needed', 'hr.view', 'word'),
  ('health_scheme', 'in', 3, 'state_on', 'needed', 'hr.view', 'date');
insert into private.hr_partner_shape (kind, dir, pos, key, class, needs, type)
select k, s.* from unnest('{job_board,applicant_system}'::text[]) k, (values
  ('out', 1, 'vacancy_ref', 'needed', 'hr.hire', 'text'),
  ('out', 2, 'title', 'needed', 'hr.hire', 'text'),
  ('out', 3, 'about', 'needed', 'hr.hire', 'text'),
  ('out', 4, 'place', 'needed', 'hr.hire', 'text'),
  ('out', 5, 'hours', 'ordinary', 'hr.hire', 'text'),
  ('out', 6, 'pay', 'ordinary', 'hr.hire', 'text'),
  ('out', 7, 'link', 'ordinary', 'hr.hire', 'text'),
  ('in', 1, 'vacancy_ref', 'needed', 'hr.hire', 'text'),
  ('in', 2, 'applicant_ref', 'ordinary', 'hr.hire', 'text'),
  ('in', 3, 'name', 'ordinary', 'hr.hire', 'text'),
  ('in', 4, 'email', 'ordinary', 'hr.hire', 'text'),
  ('in', 5, 'phone', 'ordinary', 'hr.hire', 'text')) s(dir, pos, key, class, needs, type);
insert into private.hr_partner_shape (kind, dir, pos, key, class, needs, type) values
  ('applicant_system', 'in', 6, 'stage', 'ordinary', 'hr.hire', 'word'),
  ('job_board', 'in', 6, 'advert_state', 'ordinary', 'hr.hire', 'word'),
  ('job_board', 'in', 7, 'advert_on', 'ordinary', 'hr.hire', 'date');

create table private.hr_partner_choices (
  id bigint generated always as identity primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  kind text not null,
  for_files boolean not null,
  connection_id uuid references public.integration_connections (id) on delete set null,   -- none any more: disconnected
  dir text not null,
  key text not null,
  class text not null,                                      -- as it was when this was chosen
  allowed boolean not null,
  by_id uuid references public.profiles (id) on delete set null,
  at timestamptz not null default clock_timestamp(),
  check (not for_files or connection_id is null)
);
create index hr_partner_choices_org_idx on private.hr_partner_choices (organisation_id, kind, dir, key, id desc);
create index hr_partner_choices_connection_idx on private.hr_partner_choices (connection_id);
create index hr_partner_choices_by_idx on private.hr_partner_choices (by_id);
comment on table private.hr_partner_choices is 'Who allowed or stopped which field, and when. Append-only: the newest line for a field counts.';
alter table private.hr_partner_shape enable row level security;
alter table private.hr_partner_choices enable row level security;
revoke all on private.hr_partner_shape, private.hr_partner_choices from public, anon, authenticated, service_role;

create function private.tg_hr_partner_choice_kept()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Only what follows from a deletion elsewhere: the connection, the person who chose, the business.
  if pg_catalog.pg_trigger_depth() = 1 then raise exception 'A choice about what is sent is kept as it was.' using errcode = 'P0001'; end if;
  return case tg_op when 'DELETE' then old else new end;
end;
$$;
create trigger hr_partner_choices_kept before update or delete on private.hr_partner_choices for each row execute function private.tg_hr_partner_choice_kept();

create function private.hr_partner_kind_ok(p_kind text)
returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_kind in ('payroll', 'pension', 'job_board', 'applicant_system', 'health_scheme'), false);
$$;

-- The one gate for these pages: the connections permission, HR or pay as well, and two-step sign-in (hr_can asks for it).
create function private.hr_partner_can(p_org uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_org is not null and private.has_permission(p_org, 'integrations.manage')
    and (private.hr_can(p_org, 'hr.view') or private.hr_can(p_org, 'pay.manage')), false);
$$;
create function private.require_hr_partner(p_org uuid)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.hr_partner_can(p_org) then raise exception 'You cannot manage HR connections.' using errcode = '42501'; end if;
end;
$$;

-- Another business's connection, one that isn't about HR and one that never was get the same answer.
create function private.require_hr_partner_connection(p_id uuid)
returns public.integration_connections
language plpgsql stable security definer set search_path = '' as $$
declare c public.integration_connections;
begin
  select * into c from public.integration_connections where id = p_id;
  if c.id is null or not coalesce(private.is_org_member(c.organisation_id), false) or not private.hr_partner_kind_ok(c.kind) then
    raise exception 'Connection not found.' using errcode = 'P0002';
  end if;
  perform private.require_hr_partner(c.organisation_id);
  return private.require_integration_connection(c.id);      -- the property, too
end;
$$;

-- "May this leave?" (dir out) and "do we keep this?" (dir in). p_connection null: files made or read by hand.
create function private.hr_partner_allowed(p_org uuid, p_kind text, p_connection uuid, p_dir text)
returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(s.key order by s.pos), '{}')
  from private.hr_partner_shape s
  cross join lateral (
    select c.allowed, c.class from private.hr_partner_choices c
    where c.organisation_id = p_org and c.kind = s.kind and c.dir = s.dir and c.key = s.key
      and case when p_connection is null then c.for_files else c.connection_id = p_connection and not c.for_files end
    order by c.id desc limit 1) n
  where s.kind = p_kind and s.dir = p_dir and n.allowed and n.class = s.class;
$$;
-- Every needed field of today's layout is allowed. Until then nothing is sent, not even the rest.
create function private.hr_partner_ready(p_org uuid, p_kind text, p_connection uuid, p_dir text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from private.hr_partner_shape s where s.kind = p_kind and s.dir = p_dir and s.class = 'needed'
                     and s.key <> all (private.hr_partner_allowed(p_org, p_kind, p_connection, p_dir)));
$$;
-- The last thing that happens to every row that leaves or comes in: only allowed fields of the layout are left.
create function private.hr_partner_pick(p_kind text, p_dir text, p_row jsonb, p_allowed text[])
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(s.key, coalesce(p_row -> s.key, 'null'::jsonb)), '{}')
  from private.hr_partner_shape s where s.kind = p_kind and s.dir = p_dir and s.key = any (p_allowed);
$$;

-- p_connection null: for files. p_key null: agree to every needed field that isn't agreed yet, both ways.
create function public.hr_partner_allow(p_org uuid, p_kind text, p_connection uuid, p_dir text, p_key text, p_allowed boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare c public.integration_connections; s record; n integer := 0;
begin
  if p_connection is not null then
    c := private.require_hr_partner_connection(p_connection);
    if c.organisation_id is distinct from p_org or c.kind is distinct from p_kind then raise exception 'Connection not found.' using errcode = 'P0002'; end if;
  else
    perform private.require_hr_partner(p_org);
  end if;
  if not private.hr_partner_kind_ok(p_kind) or p_allowed is null or p_key is null and not p_allowed or p_key is not null and coalesce(p_dir, '') not in ('out', 'in') then
    raise exception 'Please check the details and try again.' using errcode = 'P0001';
  end if;
  if c.location_id is null and not private.has_permission(p_org, 'locations.access_all') then
    raise exception 'This is for the whole business. Somebody who looks after every property has to choose.' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hr_partner:' || p_org::text, 0));
  for s in select x.* from private.hr_partner_shape x where x.kind = p_kind
           and case when p_key is null then x.class = 'needed' and x.key <> all (private.hr_partner_allowed(p_org, p_kind, p_connection, x.dir))
                    else x.dir = p_dir and x.key = p_key end loop
    n := n + 1;
    if s.class = 'needed' and not p_allowed then
      raise exception 'This is always needed. To stop sending it, disconnect or stop making files.' using errcode = 'P0001';
    end if;
    -- Stopping is open to everybody who gets this far; allowing needs the permission that the field belongs to.
    if p_allowed and not private.hr_can(p_org, s.needs) then
      raise exception 'Somebody who may see this detail has to allow it.' using errcode = '42501';
    end if;
    if p_allowed <> (s.key = any (private.hr_partner_allowed(p_org, p_kind, p_connection, s.dir))) then
      insert into private.hr_partner_choices (organisation_id, kind, for_files, connection_id, dir, key, class, allowed, by_id)
      values (p_org, p_kind, p_connection is null, p_connection, s.dir, s.key, s.class, p_allowed, (select auth.uid()));
    end if;
  end loop;
  if n = 0 and p_key is not null then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  perform private.hr_log(p_org, null, 'partner_fields', jsonb_build_object('kind', p_kind, 'connection_id', p_connection, 'dir', p_dir, 'field', p_key, 'allowed', p_allowed));
end;
$$;

create function private.hr_partner_choice_list(p_org uuid, p_kind text, p_connection uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('dir', s.dir, 'key', s.key, 'on', s.key = any (private.hr_partner_allowed(p_org, p_kind, p_connection, s.dir)),
           'by', case when n.id is not null then coalesce(private.person_name(p.preferred_name, p.full_name), '') end, 'at', n.at) order by s.dir desc, s.pos), '[]')
  from private.hr_partner_shape s
  left join lateral (
    select c.id, c.by_id, c.at from private.hr_partner_choices c
    where c.organisation_id = p_org and c.kind = s.kind and c.dir = s.dir and c.key = s.key
      and case when p_connection is null then c.for_files else c.connection_id = p_connection and not c.for_files end
    order by c.id desc limit 1) n on true
  left join public.profiles p on p.id = n.by_id
  where s.kind = p_kind;
$$;

-- The page: the layout, what is allowed for files and for each connection, and which companies there are. No person in it.
create function public.hr_partners(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_hr_partner(p_org);
  return jsonb_build_object(
    'whole', private.has_permission(p_org, 'locations.access_all'),
    'can', jsonb_build_object('hr.view', private.hr_can(p_org, 'hr.view'), 'pay.manage', private.hr_can(p_org, 'pay.manage'), 'hr.hire', private.hr_can(p_org, 'hr.hire')),
    'hiring_on', private.hr_part_on(p_org, 'applicants'),
    'platform_on', coalesce((select s.value from private.app_settings s where s.key = 'integrations_enabled'), 'off') = 'on',
    'practice_on', coalesce((select s.value from private.app_settings s where s.key = 'integrations_allow_mocks'), 'off') = 'on',
    'fields', (select jsonb_agg(jsonb_build_object('kind', s.kind, 'dir', s.dir, 'key', s.key, 'class', s.class, 'needs', s.needs) order by s.kind, s.dir desc, s.pos) from private.hr_partner_shape s),
    'providers', (select coalesce(jsonb_agg(jsonb_build_object('key', p.key, 'kind', p.kind, 'practice', p.is_mock, 'enabled', p.enabled) order by p.is_mock, p.key), '[]')
                  from private.integration_providers p where private.hr_partner_kind_ok(p.kind)),
    'files', (select jsonb_object_agg(k, jsonb_build_object('ready', private.hr_partner_ready(p_org, k, null, 'out'), 'ready_in', private.hr_partner_ready(p_org, k, null, 'in'),
                'choices', private.hr_partner_choice_list(p_org, k, null))) from unnest('{payroll,pension,job_board,applicant_system,health_scheme}'::text[]) k),
    'connections', (
      select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'provider', c.provider, 'practice', p.is_mock, 'enabled', p.enabled, 'status', c.status,
               'location_id', c.location_id, 'location', l.name, 'last_error', c.last_error_code, 'last_synced_at', c.last_synced_at, 'last_asked_at', c.last_sync_requested_at,
               'ready', private.hr_partner_ready(p_org, c.kind, c.id, 'out') and private.hr_partner_ready(p_org, c.kind, c.id, 'in'),
               'choices', private.hr_partner_choice_list(p_org, c.kind, c.id)) order by c.created_at, c.id), '[]')
      from public.integration_connections c join private.integration_providers p on p.key = c.provider left join public.locations l on l.id = c.location_id
      where c.organisation_id = p_org and private.hr_partner_kind_ok(c.kind)
        and (c.location_id is null or coalesce(private.can_access_location(p_org, c.location_id), false))));
end;
$$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname ~ '^(tg_|require_)?hr_partner' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end;
$$;
revoke all on function public.hr_partner_allow(uuid, text, uuid, text, text, boolean), public.hr_partners(uuid) from public, anon;
grant execute on function public.hr_partner_allow(uuid, text, uuid, text, text, boolean), public.hr_partners(uuid) to authenticated;
