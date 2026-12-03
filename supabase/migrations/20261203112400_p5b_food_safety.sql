-- F&B Hub · Phase 5b · Food safety records
--
--  * Equipment register (fridges, freezers, hot holding) with temperature limits.
--    Readings are immutable; each keeps the limits in force when it was taken.
--    A reading outside the limits opens a corrective action.
--  * Deliveries (goods-in checks). Accepted with an issue or rejected opens a
--    corrective action.
--  * Cleaning schedules (daily / weekly / monthly) with immutable sign-offs.
--    A period that ends without a sign-off is "missed" and goes to the Action Centre.
--  * Food-safety category on reported issues.
--  * Records for an inspection are read through RLS; nothing here certifies
--    anything. Limits are the business's own; suggested defaults live in the app
--    with their sources (docs/DATABASE_SCHEMA.md, Phase 5b).
-- RLS uses the set-based private.rls_* helpers (SECURITY.md §1u).

-- Module and permissions -------------------------------------------------------
update public.modules
  set status = 'available', depends_on = '{}',
      description = 'Equipment temperatures, deliveries, cleaning schedules and food safety records for an inspection.'
  where key = 'food_safety';

insert into public.permissions (key, module_key, description) values
  ('food_safety.record', 'food_safety', 'Log temperatures and deliveries and sign off cleaning'),
  ('food_safety.manage', 'food_safety', 'Set up equipment and cleaning schedules and print records for an inspection');

-- Same people who complete checks record; same people who set up checks manage.
insert into public.role_template_permissions (role_key, permission_key)
select role_key, 'food_safety.record' from public.role_template_permissions where permission_key = 'checklists.complete'
union
select role_key, 'food_safety.manage' from public.role_template_permissions where permission_key = 'checklists.manage'
on conflict do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key in ('food_safety.record', 'food_safety.manage')
on conflict do nothing;

-- Corrective actions can now come from food safety records.
alter table public.corrective_actions drop constraint corrective_actions_source_type_check;
alter table public.corrective_actions add constraint corrective_actions_source_type_check
  check (source_type in ('checklist', 'handover', 'manual', 'temperature', 'delivery'));

-- Tables -------------------------------------------------------------------------
create table public.fs_equipment (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  kind text not null check (kind in ('fridge', 'freezer', 'hot_hold', 'display', 'other')),
  min_c numeric(4,1) check (min_c is null or min_c between -40 and 120),
  max_c numeric(4,1) check (max_c is null or max_c between -40 and 120),
  archived_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (min_c is not null or max_c is not null),
  check (min_c is null or max_c is null or min_c < max_c),
  unique (location_id, name),
  unique (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);

create table public.fs_temperature_logs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  equipment_id uuid not null,
  reading_c numeric(4,1) not null check (reading_c between -50 and 150),
  min_c numeric(4,1),
  max_c numeric(4,1),
  in_range boolean not null default true,
  note text check (note is null or char_length(note) <= 500),
  action_taken text check (action_taken is null or char_length(action_taken) <= 500),
  corrective_action_id uuid references public.corrective_actions (id) on delete set null,
  recorded_by uuid default auth.uid() references auth.users (id) on delete set null,
  recorded_at timestamptz not null default now(),
  client_id uuid unique,
  foreign key (equipment_id, organisation_id) references public.fs_equipment (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);

create table public.fs_deliveries (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  supplier_name text not null check (char_length(btrim(supplier_name)) between 2 and 120),
  items text check (items is null or char_length(items) <= 500),
  invoice_ref text check (invoice_ref is null or char_length(invoice_ref) <= 60),
  chilled_temp_c numeric(4,1) check (chilled_temp_c is null or chilled_temp_c between -50 and 60),
  frozen_temp_c numeric(4,1) check (frozen_temp_c is null or frozen_temp_c between -50 and 60),
  packaging_ok boolean not null,
  dates_ok boolean not null,
  outcome text not null check (outcome in ('accepted', 'accepted_with_issue', 'rejected')),
  issue text check (issue is null or char_length(issue) <= 500),
  corrective_action_id uuid references public.corrective_actions (id) on delete set null,
  recorded_by uuid default auth.uid() references auth.users (id) on delete set null,
  recorded_at timestamptz not null default now(),
  client_id uuid unique,
  check (outcome = 'accepted' or char_length(btrim(coalesce(issue, ''))) >= 3),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);

create table public.fs_cleaning_tasks (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  title text not null check (char_length(btrim(title)) between 2 and 120),
  area text check (area is null or char_length(area) <= 80),
  frequency text not null check (frequency in ('daily', 'weekly', 'monthly')),
  method text check (method is null or char_length(method) <= 1000),
  chemicals text check (chemicals is null or char_length(chemicals) <= 300),
  sop_document_id uuid,
  starts_on date not null default current_date,
  archived_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (sop_document_id, organisation_id) references public.sop_documents (id, organisation_id)
    on delete set null (sop_document_id)
);

-- One sign-off per task per period (day, ISO week starting Monday, or month).
create table public.fs_cleaning_signoffs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  task_id uuid not null,
  period_start date not null,
  late boolean not null default false,
  note text check (note is null or char_length(note) <= 500),
  signed_by uuid default auth.uid() references auth.users (id) on delete set null,
  signed_at timestamptz not null default now(),
  client_id uuid unique,
  unique (task_id, period_start),
  foreign key (task_id, organisation_id) references public.fs_cleaning_tasks (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);

comment on table public.fs_temperature_logs is
  'Equipment temperature readings. A record-keeping aid; it does not certify food safety.';

create index fs_equipment_org_loc_idx on public.fs_equipment (organisation_id, location_id);
create index fs_temperature_logs_org_time_idx on public.fs_temperature_logs (organisation_id, recorded_at desc);
create index fs_temperature_logs_equipment_idx on public.fs_temperature_logs (equipment_id, recorded_at desc);
create index fs_temperature_logs_location_idx on public.fs_temperature_logs (location_id);
create index fs_temperature_logs_action_idx on public.fs_temperature_logs (corrective_action_id);
create index fs_temperature_logs_by_idx on public.fs_temperature_logs (recorded_by);
create index fs_deliveries_org_time_idx on public.fs_deliveries (organisation_id, recorded_at desc);
create index fs_deliveries_location_idx on public.fs_deliveries (location_id);
create index fs_deliveries_action_idx on public.fs_deliveries (corrective_action_id);
create index fs_deliveries_by_idx on public.fs_deliveries (recorded_by);
create index fs_cleaning_tasks_org_loc_idx on public.fs_cleaning_tasks (organisation_id, location_id);
create index fs_cleaning_tasks_sop_idx on public.fs_cleaning_tasks (sop_document_id);
create index fs_cleaning_signoffs_org_idx on public.fs_cleaning_signoffs (organisation_id, period_start);
create index fs_cleaning_signoffs_location_idx on public.fs_cleaning_signoffs (location_id);
create index fs_cleaning_signoffs_by_idx on public.fs_cleaning_signoffs (signed_by);

create trigger fs_equipment_set_updated_at before update on public.fs_equipment
  for each row execute function private.set_updated_at();
create trigger fs_cleaning_tasks_set_updated_at before update on public.fs_cleaning_tasks
  for each row execute function private.set_updated_at();

create trigger fs_equipment_audit after insert or update on public.fs_equipment
  for each row execute function private.audit_row_change('organisation_id');
create trigger fs_temperature_logs_audit after insert on public.fs_temperature_logs
  for each row execute function private.audit_row_change('organisation_id');
create trigger fs_deliveries_audit after insert on public.fs_deliveries
  for each row execute function private.audit_row_change('organisation_id');
create trigger fs_cleaning_tasks_audit after insert or update on public.fs_cleaning_tasks
  for each row execute function private.audit_row_change('organisation_id');
create trigger fs_cleaning_signoffs_audit after insert on public.fs_cleaning_signoffs
  for each row execute function private.audit_row_change('organisation_id');

-- Periods ------------------------------------------------------------------------
create or replace function private.fs_period_start(p_frequency text, p_day date)
returns date
language sql
immutable
set search_path = ''
as $$
  select case p_frequency
    when 'weekly' then date_trunc('week', p_day)::date
    when 'monthly' then date_trunc('month', p_day)::date
    else p_day end;
$$;

create or replace function private.fs_period_end(p_frequency text, p_start date)
returns date
language sql
immutable
set search_path = ''
as $$
  select case p_frequency
    when 'weekly' then p_start + 6
    when 'monthly' then (p_start + interval '1 month')::date - 1
    else p_start end;
$$;

grant execute on function private.fs_period_start(text, date) to authenticated;
grant execute on function private.fs_period_end(text, date) to authenticated;

-- Triggers -------------------------------------------------------------------------
create or replace function private.fs_open_action(
  p_org uuid, p_location uuid, p_source text, p_source_id uuid, p_title text, p_details text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_action uuid;
  v_user uuid;
begin
  insert into public.corrective_actions (organisation_id, location_id, source_type, source_id, title, details, created_by)
  values (p_org, p_location, p_source, p_source_id, left(p_title, 200), left(p_details, 2000), (select auth.uid()))
  returning id into v_action;
  for v_user in select * from private.members_with_permission(p_org, 'actions.resolve', p_location) loop
    perform private.notify(p_org, v_user, 'corrective_action.created', left(p_title, 200),
      left(coalesce(p_details, ''), 2000), '/actions');
  end loop;
  return v_action;
end;
$$;

create or replace function private.fs_temperature_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.fs_equipment;
  v_range text;
begin
  select * into e from public.fs_equipment
  where id = new.equipment_id and organisation_id = new.organisation_id;
  if e.id is null or e.archived_at is not null then
    raise exception 'That equipment is not in use.' using errcode = 'P0001';
  end if;
  new.location_id := e.location_id;
  new.min_c := e.min_c;
  new.max_c := e.max_c;
  new.in_range := (e.min_c is null or new.reading_c >= e.min_c) and (e.max_c is null or new.reading_c <= e.max_c);
  new.recorded_by := (select auth.uid());
  new.recorded_at := now();
  new.corrective_action_id := null;
  new.note := nullif(btrim(new.note), '');
  new.action_taken := nullif(btrim(new.action_taken), '');
  if not new.in_range then
    v_range := case
      when e.min_c is not null and e.max_c is not null then format('%s°C to %s°C', e.min_c, e.max_c)
      when e.max_c is not null then format('%s°C or below', e.max_c)
      else format('%s°C or above', e.min_c) end;
    new.corrective_action_id := private.fs_open_action(new.organisation_id, e.location_id, 'temperature', new.id,
      format('%s: %s°C (limit %s)', e.name, new.reading_c, v_range),
      concat_ws(' ', 'Equipment temperature outside its limits.',
                case when new.action_taken is not null then 'Action taken: ' || new.action_taken end,
                new.note));
  end if;
  return new;
end;
$$;

create trigger fs_temperature_logs_before_insert before insert on public.fs_temperature_logs
  for each row execute function private.fs_temperature_before_insert();

create or replace function private.fs_delivery_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.recorded_by := (select auth.uid());
  new.recorded_at := now();
  new.corrective_action_id := null;
  new.issue := nullif(btrim(new.issue), '');
  new.items := nullif(btrim(new.items), '');
  new.supplier_name := btrim(new.supplier_name);
  if new.outcome <> 'accepted' then
    new.corrective_action_id := private.fs_open_action(new.organisation_id, new.location_id, 'delivery', new.id,
      format('%s: %s', case when new.outcome = 'rejected' then 'Delivery rejected' else 'Delivery issue' end,
             new.supplier_name),
      coalesce(new.issue, ''));
  end if;
  return new;
end;
$$;

create trigger fs_deliveries_before_insert before insert on public.fs_deliveries
  for each row execute function private.fs_delivery_before_insert();

create or replace function private.fs_cleaning_task_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.starts_on := private.org_today(new.organisation_id);
  else
    -- The schedule history depends on these; create a new task instead.
    new.starts_on := old.starts_on;
    if new.frequency is distinct from old.frequency or new.location_id is distinct from old.location_id then
      raise exception 'Create a new cleaning task to change how often it is done or where.' using errcode = 'P0001';
    end if;
  end if;
  if new.sop_document_id is not null and not exists (
      select 1 from public.sop_documents d
      where d.id = new.sop_document_id and d.organisation_id = new.organisation_id and d.archived_at is null) then
    raise exception 'That procedure could not be linked.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger fs_cleaning_tasks_before_write before insert or update on public.fs_cleaning_tasks
  for each row execute function private.fs_cleaning_task_before_write();

-- Sign-offs: current period, or up to 7 days after a period ended (late, with a note).
create or replace function private.fs_signoff_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.fs_cleaning_tasks;
  v_today date;
  v_end date;
begin
  select * into t from public.fs_cleaning_tasks
  where id = new.task_id and organisation_id = new.organisation_id;
  if t.id is null or t.archived_at is not null then
    raise exception 'That cleaning task is no longer in use.' using errcode = 'P0001';
  end if;
  v_today := private.org_today(new.organisation_id);
  if new.period_start is null then
    new.period_start := private.fs_period_start(t.frequency, v_today);
  end if;
  if new.period_start <> private.fs_period_start(t.frequency, new.period_start) then
    raise exception 'That date does not match the cleaning schedule.' using errcode = 'P0001';
  end if;
  v_end := private.fs_period_end(t.frequency, new.period_start);
  if new.period_start > v_today or v_end < private.fs_period_start(t.frequency, t.starts_on)
     or v_end < v_today - 7 then
    raise exception 'That cleaning can no longer be signed off.' using errcode = 'P0001';
  end if;
  new.location_id := t.location_id;
  new.late := v_end < v_today;
  new.note := nullif(btrim(new.note), '');
  if new.late and new.note is null then
    raise exception 'Add a note to explain the late sign-off.' using errcode = 'P0001';
  end if;
  new.signed_by := (select auth.uid());
  new.signed_at := now();
  return new;
end;
$$;

create trigger fs_cleaning_signoffs_before_insert before insert on public.fs_cleaning_signoffs
  for each row execute function private.fs_signoff_before_insert();

revoke all on function private.fs_open_action(uuid, uuid, text, uuid, text, text) from public;
revoke all on function private.fs_temperature_before_insert() from public;
revoke all on function private.fs_delivery_before_insert() from public;
revoke all on function private.fs_cleaning_task_before_write() from public;
revoke all on function private.fs_signoff_before_insert() from public;

-- Cleaning schedule (RLS applies: runs as the caller) -----------------------------
create or replace function public.fs_cleaning_schedule(p_org uuid, p_from date, p_to date)
returns table (
  task_id uuid, location_id uuid, title text, area text, frequency text,
  period_start date, period_end date, status text,
  signoff_id uuid, signed_by uuid, signed_at timestamptz, note text
)
language sql
stable
set search_path = ''
as $$
  with today as (select private.org_today(p_org) as d)
  select t.id, t.location_id, t.title, t.area, t.frequency,
         p.period_start, private.fs_period_end(t.frequency, p.period_start),
         case
           when s.id is not null and s.late then 'late'
           when s.id is not null then 'done'
           when private.fs_period_end(t.frequency, p.period_start) < today.d then 'missed'
           else 'due' end,
         s.id, s.signed_by, s.signed_at, s.note
  from public.fs_cleaning_tasks t
  cross join today
  cross join lateral (
    select distinct private.fs_period_start(t.frequency, g::date) as period_start
    from generate_series(greatest(p_from, p_to - 92), least(p_to, today.d), interval '1 day') g
  ) p
  left join public.fs_cleaning_signoffs s on s.task_id = t.id and s.period_start = p.period_start
  where t.organisation_id = p_org
    and p.period_start >= private.fs_period_start(t.frequency, t.starts_on)
    and (t.archived_at is null or s.id is not null
         or p.period_start < private.fs_period_start(t.frequency, (t.archived_at at time zone 'Europe/London')::date))
  order by p.period_start desc, t.title;
$$;

grant execute on function public.fs_cleaning_schedule(uuid, date, date) to authenticated;

-- Food-safety category on issues --------------------------------------------------
alter table public.incident_reports
  add column food_category text
    check (food_category is null or food_category in ('complaint', 'suspected_illness', 'pest', 'foreign_body', 'other'));
alter table public.incident_reports
  add constraint incident_reports_food_category_kind check (food_category is null or kind = 'food_safety');

create or replace function private.incident_food_category()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'food_safety' and new.food_category is null
     and (tg_op = 'INSERT' or old.food_category is not null) then
    raise exception 'Choose what kind of food safety issue this is.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.incident_food_category() from public;

create trigger incident_reports_food_category before insert or update on public.incident_reports
  for each row execute function private.incident_food_category();

grant insert (food_category) on public.incident_reports to authenticated;
grant update (food_category) on public.incident_reports to authenticated;

-- Security -------------------------------------------------------------------------
alter table public.fs_equipment enable row level security;
alter table public.fs_temperature_logs enable row level security;
alter table public.fs_deliveries enable row level security;
alter table public.fs_cleaning_tasks enable row level security;
alter table public.fs_cleaning_signoffs enable row level security;

revoke all on public.fs_equipment, public.fs_temperature_logs, public.fs_deliveries,
  public.fs_cleaning_tasks, public.fs_cleaning_signoffs from anon, authenticated;

grant select on public.fs_equipment, public.fs_temperature_logs, public.fs_deliveries,
  public.fs_cleaning_tasks, public.fs_cleaning_signoffs to authenticated;
grant insert (organisation_id, location_id, name, kind, min_c, max_c) on public.fs_equipment to authenticated;
grant update (name, kind, min_c, max_c, archived_at) on public.fs_equipment to authenticated;
grant insert (organisation_id, equipment_id, reading_c, note, action_taken, client_id)
  on public.fs_temperature_logs to authenticated;
grant insert (organisation_id, location_id, supplier_name, items, invoice_ref, chilled_temp_c, frozen_temp_c,
  packaging_ok, dates_ok, outcome, issue, client_id) on public.fs_deliveries to authenticated;
grant insert (organisation_id, location_id, title, area, frequency, method, chemicals, sop_document_id)
  on public.fs_cleaning_tasks to authenticated;
grant update (title, area, method, chemicals, sop_document_id, archived_at) on public.fs_cleaning_tasks to authenticated;
grant insert (organisation_id, task_id, period_start, note, client_id) on public.fs_cleaning_signoffs to authenticated;
-- Records are immutable: no update or delete grants on logs, deliveries or sign-offs.

-- Equipment
create policy "Members can view equipment at their properties"
  on public.fs_equipment for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
create policy "Food safety managers can add equipment"
  on public.fs_equipment for insert to authenticated
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
create policy "Food safety managers can change equipment"
  on public.fs_equipment for update to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  )
  with check (coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false));

-- Temperature logs
create policy "Members can view temperature records at their properties"
  on public.fs_temperature_logs for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
create policy "Staff can log temperatures at their properties"
  on public.fs_temperature_logs for insert to authenticated
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.record')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );

-- Deliveries
create policy "Members can view deliveries at their properties"
  on public.fs_deliveries for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
create policy "Staff can record deliveries at their properties"
  on public.fs_deliveries for insert to authenticated
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.record')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );

-- Cleaning tasks
create policy "Members can view cleaning tasks at their properties"
  on public.fs_cleaning_tasks for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
create policy "Food safety managers can add cleaning tasks"
  on public.fs_cleaning_tasks for insert to authenticated
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
create policy "Food safety managers can change cleaning tasks"
  on public.fs_cleaning_tasks for update to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  )
  with check (coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false));

-- Cleaning sign-offs
create policy "Members can view cleaning sign-offs at their properties"
  on public.fs_cleaning_signoffs for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
create policy "Staff can sign off cleaning at their properties"
  on public.fs_cleaning_signoffs for insert to authenticated
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.record')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
