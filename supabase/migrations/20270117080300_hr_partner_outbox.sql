-- Taventra Hub · Sending to a company that HR works with, and trying again (plan "HR: the 7 pillars", task 24).
--
--  * private.hr_partner_batches: one press of "Send" or "Make a file": what, for which period, how many. Its id is the key that the
--    company gets with every try, so a second try is the same batch. private.hr_partner_outbox: one line a person or vacancy, with a
--    key of its own, how it went and nothing about the person. Values are read by hr_partner_batch() at the moment of sending and are
--    never stored or logged.
--  * The try itself is an ordinary run of today's framework (integration_sync_runs, one job, at most 5 tries, one call a try). A retry
--    sends only the lines that have no answer yet.
--  * hr_partner_batch() and hr_partner_answers() are for the server role alone. The first asks everything again: switches, connection,
--    module, what is allowed now, whether the payroll file, vacancy or person is still there.
--  * A practice connection gets made-up people from private.hr_partner_practice() and nobody else: the table refuses a line about a
--    real person for a practice company, and a made-up one for a real company.
--  * Sending the same days for the same people again needs a tick that the company deleted the earlier ones.
-- Previous integration_retry_run: 20261209400600; integration_purge: 20261209400200.
-- Reads, one small function each: hr_partner_from_run (20270117040100), hr_partner_from_benefit (…040500), hr_partner_from_vacancy (…050100).
-- Test: supabase/tests/hr_partner_send_test.sql. Rollback: docs/rollback/2027-01-17-hr-connections.sql.

create table private.hr_partner_batches (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  kind text not null check (kind in ('payroll', 'pension', 'job_board', 'applicant_system', 'health_scheme')),
  connection_id uuid references public.integration_connections (id) on delete set null,
  provider text references private.integration_providers (key),                     -- none: a file made by hand
  is_practice boolean not null default false,                                         -- set by the trigger, from the company
  source_kind text not null check (source_kind in ('pay_run', 'benefit', 'vacancy', 'practice')),
  source_id uuid,
  location_id uuid,
  from_on date,
  to_on date,
  replaces_id uuid references private.hr_partner_batches (id) on delete set null,
  people integer not null default 0,
  received integer not null default 0,
  refused integer not null default 0,
  made_by uuid references public.profiles (id) on delete set null,
  made_at timestamptz not null default clock_timestamp(),
  stopped_at timestamptz,                                                             -- the company was disconnected
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete set null (location_id),
  unique (id, organisation_id),
  check ((source_kind = 'practice') = (source_id is null)),
  check (is_practice = (source_kind = 'practice'))
);
create index hr_partner_batches_org_idx on private.hr_partner_batches (organisation_id, made_at desc);
create index hr_partner_batches_connection_idx on private.hr_partner_batches (connection_id);
create index hr_partner_batches_provider_idx on private.hr_partner_batches (provider);
create index hr_partner_batches_location_idx on private.hr_partner_batches (location_id, organisation_id);
create index hr_partner_batches_replaces_idx on private.hr_partner_batches (replaces_id);
create index hr_partner_batches_made_by_idx on private.hr_partner_batches (made_by);

create table private.hr_partner_outbox (
  id uuid primary key default gen_random_uuid(),            -- the line's key at the company
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  batch_id uuid not null,
  membership_id uuid,
  vacancy_id uuid,
  practice_key text,
  state text not null default 'waiting' check (state in ('waiting', 'sent', 'received', 'refused', 'cancelled', 'no_answer')),
  attempt integer not null default 0,
  answer_code text check (answer_code in ('no_payroll_number', 'unknown_person', 'missing_detail', 'not_accepted', 'other', 'gone')),
  answered_at timestamptz,
  foreign key (batch_id, organisation_id) references private.hr_partner_batches (id, organisation_id) on delete cascade,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  foreign key (vacancy_id, organisation_id) references private.hr_vacancies (id, organisation_id) on delete cascade,
  check (num_nonnulls(membership_id, vacancy_id, practice_key) = 1),
  unique (batch_id, membership_id),
  unique (batch_id, vacancy_id),
  unique (batch_id, practice_key)
);
create index hr_partner_outbox_batch_idx on private.hr_partner_outbox (batch_id, organisation_id);
create index hr_partner_outbox_member_idx on private.hr_partner_outbox (membership_id, organisation_id);
create index hr_partner_outbox_vacancy_idx on private.hr_partner_outbox (vacancy_id, organisation_id);
create index hr_partner_outbox_org_idx on private.hr_partner_outbox (organisation_id);
comment on table private.hr_partner_outbox is 'What was sent to a company, one line a person or vacancy: how it went, never a value.';
alter table private.hr_partner_batches enable row level security;
alter table private.hr_partner_outbox enable row level security;
revoke all on private.hr_partner_batches, private.hr_partner_outbox from public, anon, authenticated, service_role;

alter table public.integration_sync_runs add column hr_batch_id uuid references private.hr_partner_batches (id) on delete set null;
create index integration_sync_runs_hr_batch_idx on public.integration_sync_runs (hr_batch_id);

-- The company decides whether a batch is practice, not whoever writes the row.
create function private.tg_hr_partner_batch()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  if tg_op = 'UPDATE' then
    if (new.id, new.organisation_id, new.kind, new.provider, new.is_practice, new.source_kind, new.source_id) is distinct from
       (old.id, old.organisation_id, old.kind, old.provider, old.is_practice, old.source_kind, old.source_id)
       or new.connection_id is not null and new.connection_id is distinct from old.connection_id then
      raise exception 'What was sent does not change.' using errcode = 'P0001';
    end if;
    return new;
  end if;
  new.is_practice := false; new.provider := null;
  if new.connection_id is not null then
    select x.organisation_id, x.kind, x.provider, p.is_mock into c
    from public.integration_connections x join private.integration_providers p on p.key = x.provider where x.id = new.connection_id;
    if c.organisation_id is distinct from new.organisation_id or c.kind is distinct from new.kind then
      raise exception 'Connection not found.' using errcode = 'P0002';
    end if;
    new.provider := c.provider; new.is_practice := c.is_mock;
  end if;
  if new.is_practice <> (new.source_kind = 'practice') then
    raise exception 'A practice connection sends made-up people only.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger hr_partner_batches_checked before insert or update on private.hr_partner_batches for each row execute function private.tg_hr_partner_batch();
create function private.tg_hr_partner_line()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select b.is_practice from private.hr_partner_batches b where b.id = new.batch_id) is distinct from (new.practice_key is not null) then
    raise exception 'A practice connection sends made-up people only.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger hr_partner_outbox_checked before insert or update of batch_id, membership_id, vacancy_id, practice_key on private.hr_partner_outbox
  for each row execute function private.tg_hr_partner_line();

-- However a connection goes, what waited is cancelled and what had no answer says so. The credential goes with integration_delete_connection().
create function private.tg_hr_partner_disconnected()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update private.hr_partner_outbox o set state = case o.state when 'sent' then 'no_answer' else 'cancelled' end, answered_at = now()
  from private.hr_partner_batches b where b.connection_id = old.id and o.batch_id = b.id and o.state in ('waiting', 'sent');
  update private.hr_partner_batches set stopped_at = now() where connection_id = old.id and stopped_at is null;
  return old;
end;
$$;
create trigger hr_partner_disconnected before delete on public.integration_connections for each row execute function private.tg_hr_partner_disconnected();

-- Made-up people and one made-up job, for practice only. The third has no payroll number, so that a refusal can be seen.
create function private.hr_partner_practice(p_kind text)
returns table (key text, data jsonb)
language sql immutable set search_path = '' as $$
  select 'practice-' || lpad(n::text, 2, '0'), jsonb_build_object('person_ref', 'practice-' || lpad(n::text, 2, '0'), 'name', nm,
    'payroll_number', case when n <> 3 then 'P' || (1000 + n) end, 'start_on', date '2024-03-04' + n * 31, 'end_on', case when n = 8 then date '2026-12-19' end,
    'worked_minutes', 1800 + n * 60, 'holiday_minutes', case when n % 3 = 0 then 480 else 0 end, 'bonus_pence', case when n = 2 then 15000 else 0 end, 'tips_pence', 2000 + n * 111,
    'sick_days', case when n = 5 then 2 else 0 end, 'ni_number', 'QQ1234' || lpad(n::text, 2, '0') || 'C', 'home_address', n || ' Example Street, Exampletown, EX1 1AA', 'birth_on', date '1990-01-01' + n * 200,
    'pay_pence', (1800 + n * 60) * 22, 'holiday_pay_pence', case when n % 3 = 0 then 10560 else 0 end, 'joined_on', date '2026-04-01', 'left_on', case when n = 8 then date '2026-12-19' end)
  from (select z.nm, z.n::integer as n from unnest('{Pat Practice,Robin Sample,Kim Example,Alex Madeup,Sam Pretend,Jo Specimen,Lee Notreal,Max Trial}'::text[]) with ordinality z(nm, n)) x
  where p_kind in ('payroll', 'pension') or p_kind = 'health_scheme' and n in (1, 2, 4, 8)
  union all
  select 'practice-job', jsonb_build_object('vacancy_ref', 'practice-job', 'title', 'Practice waiter', 'about', 'A made-up job. Nobody is wanted.', 'place', 'Practice Hotel, Exampletown',
    'hours', '30 hours a week', 'pay', '£13.00 to £14.00 an hour', 'link', '/jobs/practice')
  where p_kind in ('job_board', 'applicant_system');
$$;

-- Readers ------------------------------------------------------------------------------------------------------------------
-- Each gives who or what a source is about, and builds one row with the asked-for fields only: a field that isn't asked for isn't read.

-- A kept payroll file: its people and figures. The payroll number and personal details are today's.
create function private.hr_partner_from_run(r private.pay_runs, p_member uuid, p_keys text[])
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('person_ref', m.id, 'name', x ->> 'full_name')
    || case when 'payroll_number' = any (p_keys) then jsonb_build_object('payroll_number', sp.payroll_id) else '{}' end
    || case when 'start_on' = any (p_keys) then jsonb_build_object('start_on', m.starts_on) else '{}' end
    || case when 'end_on' = any (p_keys) then jsonb_build_object('end_on', m.ends_on) else '{}' end
    || case when 'worked_minutes' = any (p_keys) then jsonb_build_object('worked_minutes', x -> 'paid_minutes') else '{}' end
    || case when 'holiday_minutes' = any (p_keys) then jsonb_build_object('holiday_minutes', x -> 'leave_minutes') else '{}' end
    || case when 'bonus_pence' = any (p_keys) then jsonb_build_object('bonus_pence', x -> 'bonus_pence') else '{}' end
    || case when 'tips_pence' = any (p_keys) then jsonb_build_object('tips_pence', x -> 'tips_pence') else '{}' end
    || case when 'sick_days' = any (p_keys) then jsonb_build_object('sick_days', x -> 'sick_days') else '{}' end
    -- Not known is empty, never 0.
    || case when 'pay_pence' = any (p_keys) then jsonb_build_object('pay_pence', case x ->> 'pay_type' when 'salary' then x -> 'salary_period_pence' when 'hourly' then x -> 'gross_pence' end) else '{}' end
    || case when 'holiday_pay_pence' = any (p_keys) then jsonb_build_object('holiday_pay_pence', case x ->> 'pay_type' when 'salary' then 0
         when 'hourly' then (x ->> 'rolled_up_pence')::bigint + case when x ->> 'holiday_rate_pence' is not null then (x ->> 'holiday_pence')::bigint else (x ->> 'leave_pence')::bigint end end) else '{}' end
    || case when 'birth_on' = any (p_keys) then jsonb_build_object('birth_on', sp.date_of_birth) else '{}' end
    || case when 'home_address' = any (p_keys) then jsonb_build_object('home_address', nullif(concat_ws(', ', sp.address_line1, sp.address_line2, sp.town, sp.postcode), '')) else '{}' end
    || case when 'ni_number' = any (p_keys) then jsonb_build_object('ni_number', case when sp.ni_number_enc is not null then extensions.pgp_sym_decrypt(sp.ni_number_enc, private.hr_key()) end) else '{}' end
  from jsonb_array_elements(r.rows) x
  join public.memberships m on m.id = p_member and m.organisation_id = r.organisation_id
  left join private.staff_personal sp on sp.membership_id = m.id
  where (x ->> 'membership_id')::uuid = p_member;
$$;
-- Health cover: joined or left, with the days. Nothing else is held.
create function private.hr_partner_from_benefit(p_benefit uuid, p_member uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('person_ref', x.membership_id, 'name', private.person_name(p.full_name, p.preferred_name), 'joined_on', x.joined_on, 'left_on', case when x.state = 'left' then x.on_date end)
  from private.hr_benefit_members x join public.memberships m on m.id = x.membership_id join public.profiles p on p.id = m.user_id
  where x.benefit_id = p_benefit and x.membership_id = p_member and x.kind = 'health' and x.state in ('joined', 'left');
$$;
-- An approved vacancy as the job page shows it: no reason, no name, pay only where the business shows it.
create function private.hr_partner_from_vacancy(p_vacancy uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('vacancy_ref', v.id, 'title', j.name, 'about', v.about, 'place', l.name, 'hours', nullif(v.hours, ''),
    'pay', case when v.show_pay and v.pay_from_pence is not null then '£' || to_char(v.pay_from_pence / 100.0, 'FM999,999,990.00')
             || case when v.pay_to_pence > v.pay_from_pence then ' to £' || to_char(v.pay_to_pence / 100.0, 'FM999,999,990.00') else '' end || case v.pay_per when 'hour' then ' an hour' else ' a year' end end,
    'link', case when v.on_page and private.hr_job_org(p.slug) = v.organisation_id then '/jobs/' || p.slug end)
  from private.hr_vacancies v join public.job_positions j on j.id = v.position_id join public.locations l on l.id = v.location_id
  left join private.hr_job_pages p on p.organisation_id = v.organisation_id
  where v.id = p_vacancy and v.state = 'open' and private.hr_part_on(v.organisation_id, 'applicants');
$$;

-- One line of a batch as it would leave now, with allowed fields only; null when the person or thing isn't there any more.
create function private.hr_partner_line(b private.hr_partner_batches, o private.hr_partner_outbox, p_allowed text[])
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; r private.pay_runs;
begin
  if b.is_practice then
    select x.data into v from private.hr_partner_practice(b.kind) x where x.key = o.practice_key;
  elsif b.source_kind = 'pay_run' then
    select * into r from private.pay_runs where id = b.source_id and organisation_id = b.organisation_id and state = 'made';
    v := private.hr_partner_from_run(r, o.membership_id, p_allowed);
  elsif b.source_kind = 'benefit' then
    if b.location_id is null or exists (select 1 from public.employee_assignments a where a.membership_id = o.membership_id and a.location_id = b.location_id) then
      v := private.hr_partner_from_benefit(b.source_id, o.membership_id);
    end if;
  else
    v := private.hr_partner_from_vacancy(o.vacancy_id);
  end if;
  if v is null then return null; end if;
  return private.hr_partner_pick(b.kind, 'out', v, p_allowed);
end;
$$;

-- Without a payroll number nobody can be paid: refused here, so that somebody corrects it.
create function private.hr_partner_no_number(b private.hr_partner_batches, p_allowed text[])
returns void
language sql security definer set search_path = '' as $$
  update private.hr_partner_outbox o set state = 'refused', answer_code = 'no_payroll_number', answered_at = now()
  where b.kind = 'payroll' and o.batch_id = b.id and o.state in ('waiting', 'sent') and coalesce(btrim(private.hr_partner_line(b, o, p_allowed) ->> 'payroll_number'), '') = '';
$$;

-- What people do -------------------------------------------------------------------------------------------------------------
-- Makes a batch with its lines, after asking whether the caller may send this source. Used by "Send" and by "Make a file".
create function private.hr_partner_start(p_org uuid, p_kind text, c public.integration_connections, p_source uuid, p_again boolean)
returns private.hr_partner_batches
language plpgsql security definer set search_path = '' as $$
declare
  b private.hr_partner_batches; r private.pay_runs; g private.hr_benefits; v private.hr_vacancies; v_members uuid[]; v_before uuid;
  v_mock boolean := coalesce((select p.is_mock from private.integration_providers p where p.key = c.provider), false);
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hr_partner:' || p_org::text, 0));
  if not private.hr_can(p_org, case when p_kind in ('payroll', 'pension') then 'pay.manage' when p_kind = 'health_scheme' then 'hr.view' else 'hr.hire' end) then
    raise exception 'You cannot send this.' using errcode = '42501';
  end if;
  if not private.hr_partner_ready(p_org, p_kind, c.id, 'out') then
    raise exception 'Say first which details may be sent.' using errcode = 'P0001';
  end if;
  if v_mock <> (p_source is null) then
    raise exception '%', case when v_mock then 'A practice connection sends made-up people only.' else 'Choose what to send.' end using errcode = 'P0001';
  end if;
  if v_mock then
    insert into private.hr_partner_batches (organisation_id, kind, connection_id, source_kind, is_practice, made_by)
    values (p_org, p_kind, c.id, 'practice', true, (select auth.uid())) returning * into b;
    insert into private.hr_partner_outbox (organisation_id, batch_id, practice_key) select p_org, b.id, x.key from private.hr_partner_practice(p_kind) x;
  elsif p_kind in ('payroll', 'pension') then
    r := private.require_pay_run(p_source);
    if r.organisation_id <> p_org then raise exception 'Payroll file not found.' using errcode = 'P0002'; end if;
    perform private.pay_lock(p_org);
    select * into r from private.pay_runs where id = p_source for update;
    if r.state <> 'made' then raise exception 'This payroll file was replaced or taken back. Use the newer one.' using errcode = 'P0001'; end if;
    if c.location_id is not null and r.location_id is distinct from c.location_id then
      raise exception 'This connection is for one property. Choose a payroll file of that property.' using errcode = 'P0001';
    end if;
    -- Paid twice for the same days: the company has to delete the earlier ones first.
    select x.id into v_before from private.hr_partner_batches x
    where x.organisation_id = p_org and x.kind = p_kind and x.source_kind = 'pay_run' and x.from_on <= r.to_on and x.to_on >= r.from_on
      and not (c.id is null and x.provider is null)                        -- a file may be made as often as you like
      and exists (select 1 from private.hr_partner_outbox o where o.batch_id = x.id and o.membership_id = any (r.members) and o.state <> 'cancelled' and (o.state <> 'refused' or x.provider is null))
    order by x.made_at desc limit 1;
    if v_before is not null and not coalesce(p_again, false) then
      raise exception 'These people''s pay for some of these days was given to a company before. Ask it to delete that first, or they could be paid twice.' using errcode = 'P0001', hint = 'hr_partner_before';
    end if;
    insert into private.hr_partner_batches (organisation_id, kind, connection_id, source_kind, source_id, location_id, from_on, to_on, replaces_id, made_by)
    values (p_org, p_kind, c.id, 'pay_run', r.id, r.location_id, r.from_on, r.to_on, v_before, (select auth.uid())) returning * into b;
    insert into private.hr_partner_outbox (organisation_id, batch_id, membership_id)
    select p_org, b.id, m.id from public.memberships m where m.organisation_id = p_org and m.id = any (r.members);
    -- As after a download: taking the file back now asks whether anybody was paid from it.
    if p_kind = 'payroll' then update private.pay_runs set downloaded_at = coalesce(downloaded_at, now()) where id = r.id; end if;
  elsif p_kind = 'health_scheme' then
    select * into g from private.hr_benefits where id = p_source and organisation_id = p_org and kind = 'health';
    if g.id is null then raise exception 'Benefit not found.' using errcode = 'P0002'; end if;
    insert into private.hr_partner_batches (organisation_id, kind, connection_id, source_kind, source_id, location_id, made_by)
    values (p_org, p_kind, c.id, 'benefit', g.id, c.location_id, (select auth.uid())) returning * into b;
    insert into private.hr_partner_outbox (organisation_id, batch_id, membership_id)
    select p_org, b.id, x.membership_id from private.hr_benefit_members x
    where x.benefit_id = g.id and x.state in ('joined', 'left') and x.membership_id in (select private.rls_hr_people('hr.view'))
      and (c.location_id is null or exists (select 1 from public.employee_assignments a where a.membership_id = x.membership_id and a.location_id = c.location_id));
  else
    v := private.hr_vacancy_for(p_source);
    if v.organisation_id <> p_org then raise exception 'Not found.' using errcode = 'P0002'; end if;
    if v.state <> 'open' then raise exception 'Only an approved vacancy that is open can be sent.' using errcode = 'P0001'; end if;
    if c.location_id is not null and v.location_id <> c.location_id then raise exception 'This connection is for another property.' using errcode = 'P0001'; end if;
    insert into private.hr_partner_batches (organisation_id, kind, connection_id, source_kind, source_id, location_id, made_by)
    values (p_org, p_kind, c.id, 'vacancy', v.id, v.location_id, (select auth.uid())) returning * into b;
    insert into private.hr_partner_outbox (organisation_id, batch_id, vacancy_id) values (p_org, b.id, v.id);
  end if;
  update private.hr_partner_batches x set people = (select count(*) from private.hr_partner_outbox o where o.batch_id = b.id) where x.id = b.id returning * into b;
  if b.people = 0 then raise exception 'There is nobody to send.' using errcode = 'P0001'; end if;
  return b;
end;
$$;

create function private.hr_partner_queue(c public.integration_connections, p_batch uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce((select s.value from private.app_settings s where s.key = 'integrations_enabled'), 'off') <> 'on' then
    raise exception 'Integrations are switched off for Taventra Hub at the moment.' using errcode = 'P0001', hint = 'integration_platform_off';
  end if;
  if c.status not in ('active', 'error') or not exists (select 1 from private.integration_providers p where p.key = c.provider and p.enabled and p.supports_sending) then
    raise exception 'Switch the connection on first.' using errcode = 'P0001';
  end if;
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger, requested_by, hr_batch_id)
  values (c.organisation_id, c.id, 'manual', (select auth.uid()), p_batch);
end;
$$;

-- p_source: a payroll file, a health benefit or a vacancy; none for a practice connection.
create function public.hr_partner_send(p_connection uuid, p_source uuid, p_again boolean default false)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.integration_connections := private.require_hr_partner_connection(p_connection); b private.hr_partner_batches;
begin
  b := private.hr_partner_start(c.organisation_id, c.kind, c, p_source, p_again);
  perform private.hr_partner_queue(c, b.id);
  perform private.hr_log(c.organisation_id, null, 'partner_send', jsonb_build_object('batch_id', b.id, 'kind', b.kind, 'practice', b.is_practice, 'people', b.people));
  return b.id;
end;
$$;

create function private.hr_partner_batch_for(p_id uuid)
returns private.hr_partner_batches
language plpgsql stable security definer set search_path = '' as $$
declare b private.hr_partner_batches;
begin
  select * into b from private.hr_partner_batches where id = p_id;
  if b.id is null or not coalesce(private.is_org_member(b.organisation_id), false) then raise exception 'Not found.' using errcode = 'P0002'; end if;
  perform private.require_hr_partner(b.organisation_id);
  if not private.hr_partner_batch_seen(b) then raise exception 'Not found.' using errcode = 'P0002'; end if;
  return b;
end;
$$;
-- Whoever is limited to some properties sees a batch only when they cover everybody in it.
create function private.hr_partner_batch_seen(b private.hr_partner_batches)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(b.is_practice and (b.location_id is null or private.can_access_location(b.organisation_id, b.location_id))
    or case b.source_kind when 'vacancy' then exists (select 1 from private.hr_vacancies v where v.id = b.source_id and private.hr_place_ok(b.organisation_id, 'hr.hire', v.location_id, v.department_id))
         else private.hr_can(b.organisation_id, case b.source_kind when 'pay_run' then 'pay.manage' else 'hr.view' end)
              and (private.has_permission(b.organisation_id, 'locations.access_all')
                   or not exists (select 1 from private.hr_partner_outbox o where o.batch_id = b.id
                                  and o.membership_id not in (select private.rls_hr_people(case b.source_kind when 'pay_run' then 'pay.manage' else 'hr.view' end)))) end, false);
$$;

-- The refused ones, and those without an answer, once more: the same batch with the same keys.
create function public.hr_partner_send_again(p_batch uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare b private.hr_partner_batches := private.hr_partner_batch_for(p_batch); c public.integration_connections; n integer;
begin
  if b.connection_id is null then raise exception 'This company is not connected any more.' using errcode = 'P0001'; end if;
  c := private.require_hr_partner_connection(b.connection_id);
  if not private.hr_can(b.organisation_id, case when b.kind in ('payroll', 'pension') then 'pay.manage' when b.kind = 'health_scheme' then 'hr.view' else 'hr.hire' end) then
    raise exception 'You cannot send this.' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hr_partner:' || b.organisation_id::text, 0));
  if exists (select 1 from public.integration_sync_runs r where r.hr_batch_id = b.id
             and (r.status = 'queued' and coalesce(r.not_before, r.queued_at) > now() - interval '5 minutes' or r.status = 'running' and r.claimed_at > now() - interval '15 minutes')) then
    raise exception 'This is being sent already. Wait a few minutes.' using errcode = 'P0001';
  end if;
  update private.hr_partner_outbox set state = 'waiting', answer_code = null, answered_at = null where batch_id = b.id and state in ('waiting', 'refused', 'sent', 'no_answer');
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Everybody was received already.' using errcode = 'P0001'; end if;
  perform private.hr_partner_count(b.id);
  perform private.hr_partner_queue(c, b.id);
  perform private.hr_log(b.organisation_id, null, 'partner_send', jsonb_build_object('batch_id', b.id, 'kind', b.kind, 'practice', b.is_practice, 'people', n, 'again', true));
  return n;
end;
$$;
create function private.hr_partner_count(p_batch uuid)
returns void
language sql security definer set search_path = '' as $$
  update private.hr_partner_batches b set received = z.received, refused = z.refused
  from (select count(*) filter (where o.state = 'received') as received, count(*) filter (where o.state = 'refused') as refused from private.hr_partner_outbox o where o.batch_id = p_batch) z
  where b.id = p_batch;
$$;

-- The file made by hand: the same layout and the same rule about fields. The caller sees the values, so they need the permission of each.
create function public.hr_partner_file(p_org uuid, p_kind text, p_source uuid, p_again boolean default false)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b private.hr_partner_batches; c public.integration_connections; v_allowed text[]; v_rows jsonb; n integer;
begin
  perform private.require_hr_partner(p_org);
  if not private.hr_partner_kind_ok(p_kind) then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  v_allowed := private.hr_partner_allowed(p_org, p_kind, null, 'out');
  if exists (select 1 from private.hr_partner_shape s where s.kind = p_kind and s.dir = 'out' and s.key = any (v_allowed) and not private.hr_can(p_org, s.needs)) then
    raise exception 'This file has details that you cannot see. Somebody who can has to make it.' using errcode = '42501';
  end if;
  b := private.hr_partner_start(p_org, p_kind, c, p_source, p_again);
  if 'ni_number' = any (v_allowed) or 'home_address' = any (v_allowed) or 'birth_on' = any (v_allowed) then
    if exists (select 1 from private.hr_partner_outbox o where o.batch_id = b.id and o.membership_id not in (select private.rls_hr_people('hr.view'))) then
      raise exception 'This file has details that you cannot see. Somebody who can has to make it.' using errcode = '42501';
    end if;
  end if;
  perform private.hr_partner_no_number(b, v_allowed);
  update private.hr_partner_outbox set state = 'sent', attempt = 1 where batch_id = b.id and state = 'waiting';
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Nobody in this payroll file has a payroll number. Add it on each person''s page first.' using errcode = 'P0001'; end if;
  perform private.hr_partner_count(b.id);
  select coalesce(jsonb_agg(x.j order by lower(x.j ->> 'name'), x.id), '[]') into v_rows
  from (select o.id, private.hr_partner_line(b, o, v_allowed) as j from private.hr_partner_outbox o where o.batch_id = b.id and o.state = 'sent') x where x.j is not null;
  perform private.hr_log(p_org, null, 'partner_file', jsonb_build_object('batch_id', b.id, 'kind', p_kind, 'people', b.people, 'fields', to_jsonb(v_allowed)));
  return jsonb_build_object('batch', b.id, 'business', p_org, 'kind', p_kind, 'from', b.from_on, 'to', b.to_on, 'fields', to_jsonb(v_allowed), 'rows', v_rows, 'left_out', b.people - n);
end;
$$;

-- What there is to send: ids and names of files, benefits and vacancies within the caller's reach.
create function public.hr_partner_sources(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_hr_partner(p_org);
  return jsonb_build_object(
    'pay_runs', case when private.hr_can(p_org, 'pay.manage') then (
      select coalesce(jsonb_agg(jsonb_build_object('id', x ->> 'id', 'from', x ->> 'from', 'to', x ->> 'to', 'location_id', x ->> 'location_id', 'location', x ->> 'location', 'people', x -> 'people') order by x ->> 'to' desc, x ->> 'made_at' desc), '[]')
      from jsonb_array_elements(public.pay_runs(p_org)) x where x ->> 'state' = 'made') else '[]' end,
    'benefits', case when private.hr_can(p_org, 'hr.view') then (
      select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'kind', b.kind, 'name', b.name) order by lower(b.name), b.id), '[]')
      from private.hr_benefits b where b.organisation_id = p_org and b.kind in ('health', 'pension') and b.ended_at is null) else '[]' end,
    'vacancies', case when private.hr_part_on(p_org, 'applicants') then (
      select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'name', j.name, 'location_id', v.location_id, 'location', l.name) order by lower(j.name), v.id), '[]')
      from private.hr_vacancies v join public.job_positions j on j.id = v.position_id join public.locations l on l.id = v.location_id
      where v.organisation_id = p_org and v.state = 'open' and private.hr_place_ok(p_org, 'hr.hire', v.location_id, v.department_id) and not private.hr_applied_myself(v.id)) else '[]' end);
end;
$$;

-- What was sent, newest first. Names of refused people are looked up now, for whoever may see them; they are not kept here.
create function public.hr_partner_history(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_hr_partner(p_org);
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'kind', b.kind, 'practice', b.is_practice, 'provider', b.provider, 'connected', b.connection_id is not null, 'connection_id', b.connection_id, 'file', b.provider is null,
        'source', b.source_kind, 'from', b.from_on, 'to', b.to_on, 'at', b.made_at, 'by', private.person_name(p.preferred_name, p.full_name), 'stopped_at', b.stopped_at,
        'people', b.people, 'received', b.received, 'refused', b.refused,
        'open', (select count(*) from private.hr_partner_outbox o where o.batch_id = b.id and o.state in ('waiting', 'sent')),
        'cancelled', (select count(*) from private.hr_partner_outbox o where o.batch_id = b.id and o.state = 'cancelled'),
        'tries', (select coalesce(jsonb_agg(jsonb_build_object('at', coalesce(r.claimed_at, r.not_before, r.queued_at), 'status', r.status, 'code', r.error_code) order by r.queued_at, r.attempt), '[]')
                  from public.integration_sync_runs r where r.hr_batch_id = b.id),
        'refusals', (select coalesce(jsonb_agg(jsonb_build_object('membership_id', o.membership_id, 'code', o.answer_code,
                       'name', case when o.practice_key is not null then (select x.data ->> 'name' from private.hr_partner_practice(b.kind) x where x.key = o.practice_key)
                                    else (select private.person_name(q.preferred_name, q.full_name) from public.memberships m join public.profiles q on q.id = m.user_id where m.id = o.membership_id) end) order by o.id), '[]')
                     from (select * from private.hr_partner_outbox z where z.batch_id = b.id and z.state = 'refused' order by z.id limit 50) o)) order by b.made_at desc, b.id), '[]')
    from (select x.* from private.hr_partner_batches x where x.organisation_id = p_org and private.hr_partner_batch_seen(x) order by x.made_at desc limit 100) b
    left join public.profiles p on p.id = b.made_by);
end;
$$;

-- Sending stops at once: what waits is cancelled, the credential is deleted. What the company holds is theirs to delete.
create function public.hr_partner_disconnect(p_connection uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare c public.integration_connections := private.require_hr_partner_connection(p_connection);
begin
  perform private.hr_log(c.organisation_id, null, 'partner_disconnect', jsonb_build_object('kind', c.kind));
  perform public.integration_delete_connection(c.id);
end;
$$;

-- What the server does (service role only) --------------------------------------------------------------------------------
-- The lines of a claimed run that have no answer yet, read now. Null: not a sending run. {stop}: nothing may leave, and why (a fixed word).
create function public.hr_partner_batch(p_run uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.integration_sync_runs; c public.integration_connections; p private.integration_providers; b private.hr_partner_batches; v_allowed text[]; v_lines jsonb;
begin
  select * into r from public.integration_sync_runs where id = p_run and status = 'running' and claimed_at > now() - interval '15 minutes';
  if r.id is null then raise exception 'This sync run is not open.' using errcode = 'P0001'; end if;
  if r.hr_batch_id is null then return null; end if;
  select * into b from private.hr_partner_batches where id = r.hr_batch_id for update;
  select * into c from public.integration_connections where id = r.connection_id;
  select * into p from private.integration_providers where key = c.provider;
  if b.connection_id is distinct from c.id or b.stopped_at is not null or c.status not in ('active', 'error') or not p.enabled or not p.supports_sending
     or coalesce((select s.value from private.app_settings s where s.key = 'integrations_enabled'), 'off') <> 'on'
     or p.is_mock and coalesce((select s.value from private.app_settings s where s.key = 'integrations_allow_mocks'), 'off') <> 'on'
     or not private.module_enabled(b.organisation_id, 'hr_pay')
     or not exists (select 1 from public.organisations g where g.id = b.organisation_id and g.archived_at is null and g.suspended_at is null) then
    return jsonb_build_object('stop', 'off');
  end if;
  if not private.hr_partner_ready(b.organisation_id, b.kind, c.id, 'out') then return jsonb_build_object('stop', 'fields'); end if;
  v_allowed := private.hr_partner_allowed(b.organisation_id, b.kind, c.id, 'out');

  -- Gone since: the payroll file was replaced or taken back, the vacancy closed, the person taken off the list.
  update private.hr_partner_outbox o set state = 'cancelled', answer_code = 'gone', answered_at = now()
  where o.batch_id = b.id and o.state in ('waiting', 'sent') and private.hr_partner_line(b, o, v_allowed) is null;
  perform private.hr_partner_no_number(b, v_allowed);
  update private.hr_partner_outbox o set state = 'sent', attempt = o.attempt + 1 where o.batch_id = b.id and o.state in ('waiting', 'sent');
  select coalesce(jsonb_agg(jsonb_build_object('key', o.id, 'data', private.hr_partner_line(b, o, v_allowed)) order by o.id), '[]') into v_lines
  from private.hr_partner_outbox o where o.batch_id = b.id and o.state = 'sent';
  perform private.hr_partner_count(b.id);
  return jsonb_build_object('key', b.id, 'kind', b.kind, 'practice', b.is_practice, 'from', b.from_on, 'to', b.to_on, 'replaces', b.replaces_id, 'fields', to_jsonb(v_allowed), 'lines', v_lines);
end;
$$;

-- [{key, ok, code}]: what the company said about each line. Unknown keys are not counted; an unknown reason becomes "other".
create function public.hr_partner_answers(p_run uuid, p_answers jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.integration_sync_runs; v_out jsonb;
begin
  select * into r from public.integration_sync_runs where id = p_run and status = 'running' and claimed_at > now() - interval '15 minutes';
  if r.id is null or r.hr_batch_id is null then raise exception 'This sync run is not open.' using errcode = 'P0001'; end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'array' or jsonb_array_length(p_answers) > 5000 then raise exception 'The answer is not valid.' using errcode = '22023'; end if;
  perform 1 from private.hr_partner_batches where id = r.hr_batch_id for update;
  with a as (
    select distinct on (x ->> 'key') x ->> 'key' as key, x -> 'ok' = 'true'::jsonb as ok, x ->> 'code' as code from jsonb_array_elements(p_answers) x
    where jsonb_typeof(x) = 'object' and jsonb_typeof(x -> 'ok') = 'boolean' order by x ->> 'key', x -> 'ok' = 'true'::jsonb)
  update private.hr_partner_outbox o set state = case when a.ok then 'received' else 'refused' end, answered_at = now(),
    answer_code = case when not a.ok then private.hr_partner_code(a.code) end
  from a where o.batch_id = r.hr_batch_id and o.id::text = a.key and o.state = 'sent';
  perform private.hr_partner_count(r.hr_batch_id);
  select jsonb_build_object('received', b.received, 'refused', b.refused, 'open', (select count(*) from private.hr_partner_outbox o where o.batch_id = b.id and o.state in ('waiting', 'sent'))) into v_out
  from private.hr_partner_batches b where b.id = r.hr_batch_id;
  return v_out;
end;
$$;
create function private.hr_partner_code(p_code text)
returns text
language sql immutable set search_path = '' as $$
  select case when p_code in ('no_payroll_number', 'unknown_person', 'missing_detail', 'not_accepted') then p_code else 'other' end;
$$;

-- Today's framework -------------------------------------------------------------------------------------------------------
do $mig$
declare d text := pg_catalog.pg_get_functiondef('public.integration_retry_run(uuid,integer)'::regprocedure); e text;
begin
  -- A retry stays with its batch, and two batches of one company don't stand in each other's way.
  e := replace(replace(replace(d, 'where n.connection_id = r.connection_id', 'where n.connection_id = r.connection_id and n.hr_batch_id is not distinct from r.hr_batch_id'),
    'not_before, retry_of)', 'not_before, retry_of, hr_batch_id)'), 'make_interval(secs => p_delay_seconds), r.id)', 'make_interval(secs => p_delay_seconds), r.id, r.hr_batch_id)');
  if length(e) <> length(d) + length(' and n.hr_batch_id is not distinct from r.hr_batch_id') + length(', hr_batch_id') + length(', r.hr_batch_id') then
    raise exception 'integration_retry_run is not the expected version; nothing changed.';
  end if;
  execute e;
end;
$mig$;

-- Lines go after 12 months; the batch keeps its numbers for as long as payroll files are kept (6 years).
create or replace function private.integration_purge()
returns void
language sql security definer set search_path = '' as $$
  delete from public.integration_webhook_events where received_at < now() - interval '30 days';
  delete from public.integration_sync_runs
  where finished_at is not null and finished_at < now() - interval '90 days';
  delete from private.hr_partner_outbox o using private.hr_partner_batches b where b.id = o.batch_id and b.made_at < now() - interval '12 months';
  delete from private.hr_partner_batches where made_at < now() - interval '6 years';
$$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname ~ '^(tg_|require_)?hr_partner' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ '^hr_partner' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to %s', f, case when f::text ~ '^(public\.)?hr_partner_(batch|answers)\(' then 'service_role' else 'authenticated' end);
  end loop;
end;
$$;
