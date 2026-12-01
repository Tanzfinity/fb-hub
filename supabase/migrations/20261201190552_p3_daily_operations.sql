-- F&B Hub · Phase 3 · Daily Operations: checklists, responses, corrective actions
--
-- Templates are edited by publishing a new immutable version. Runs record one
-- completion of a version at a location; responses are append-only (the latest
-- response per item counts) and carry device time so offline work is honest.

create table public.checklist_templates (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid, -- null = every location
  name text not null check (char_length(btrim(name)) between 2 and 120),
  description text check (description is null or char_length(description) <= 500),
  category text not null default 'other'
    check (category in ('opening', 'closing', 'cleaning', 'food_safety', 'safety', 'other')),
  frequency text not null default 'daily' check (frequency in ('daily', 'weekly', 'on_demand')),
  weekdays smallint[] not null default '{1,2,3,4,5,6,7}'
    check (cardinality(weekdays) between 1 and 7 and weekdays <@ '{1,2,3,4,5,6,7}'::smallint[]),
  due_time time, -- local time; null = any time that day
  current_version_id uuid,
  archived_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);

create table public.checklist_template_versions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  template_id uuid not null,
  version_no int not null check (version_no > 0),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (template_id, version_no),
  unique (id, organisation_id),
  unique (id, template_id),
  foreign key (template_id, organisation_id) references public.checklist_templates (id, organisation_id) on delete cascade
);

alter table public.checklist_templates
  add foreign key (current_version_id) references public.checklist_template_versions (id) on delete set null;

create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  version_id uuid not null,
  position int not null check (position >= 0),
  kind text not null check (kind in ('check', 'text', 'number', 'temperature', 'photo')),
  label text not null check (char_length(btrim(label)) between 1 and 200),
  required boolean not null default true,
  min_value numeric,
  max_value numeric,
  unit text check (unit is null or char_length(unit) <= 10),
  guidance text check (guidance is null or char_length(guidance) <= 500),
  unique (version_id, position),
  unique (id, organisation_id),
  foreign key (version_id, organisation_id) references public.checklist_template_versions (id, organisation_id) on delete cascade,
  check (min_value is null or max_value is null or min_value <= max_value),
  check (kind in ('number', 'temperature') or (min_value is null and max_value is null))
);

create table public.checklist_runs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  template_id uuid not null,
  version_id uuid not null,
  run_date date not null,
  is_scheduled boolean not null default true,
  status text not null default 'in_progress' check (status in ('in_progress', 'completed')),
  started_by uuid default auth.uid() references auth.users (id) on delete set null,
  started_at timestamptz not null default now(),
  completed_by uuid references auth.users (id) on delete set null,
  completed_at timestamptz,
  unique (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (template_id, organisation_id) references public.checklist_templates (id, organisation_id) on delete cascade,
  foreign key (version_id, template_id) references public.checklist_template_versions (id, template_id)
);

-- One scheduled run per template, location and day.
create unique index checklist_runs_one_scheduled_per_day
  on public.checklist_runs (template_id, location_id, run_date) where is_scheduled;

create table public.checklist_responses (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null unique, -- idempotency key generated on the device
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  run_id uuid not null,
  item_id uuid not null,
  value_bool boolean,
  value_text text check (value_text is null or char_length(value_text) <= 1000),
  value_number numeric,
  photo_path text check (photo_path is null or char_length(photo_path) <= 300),
  comment text check (comment is null or char_length(comment) <= 500),
  is_out_of_range boolean not null default false,
  responded_by uuid not null default auth.uid() references auth.users (id) on delete set null,
  responded_at timestamptz not null default now(),
  received_at timestamptz not null default now(),
  foreign key (run_id, organisation_id) references public.checklist_runs (id, organisation_id) on delete cascade,
  foreign key (item_id, organisation_id) references public.checklist_items (id, organisation_id)
);

create table public.corrective_actions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,
  source_type text not null default 'manual' check (source_type in ('checklist', 'handover', 'manual')),
  source_id uuid,
  title text not null check (char_length(btrim(title)) between 2 and 200),
  details text check (details is null or char_length(details) <= 2000),
  status text not null default 'open' check (status in ('open', 'resolved')),
  due_at timestamptz,
  resolution text check (resolution is null or char_length(resolution) <= 2000),
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete set null (location_id)
);

create index checklist_templates_org_idx on public.checklist_templates (organisation_id);
create index checklist_templates_location_idx on public.checklist_templates (location_id);
create index checklist_templates_current_version_idx on public.checklist_templates (current_version_id);
create index checklist_template_versions_template_idx on public.checklist_template_versions (template_id);
create index checklist_items_version_idx on public.checklist_items (version_id);
create index checklist_runs_org_date_idx on public.checklist_runs (organisation_id, run_date);
create index checklist_runs_location_idx on public.checklist_runs (location_id);
create index checklist_runs_template_idx on public.checklist_runs (template_id);
create index checklist_runs_version_idx on public.checklist_runs (version_id);
create index checklist_responses_run_idx on public.checklist_responses (run_id);
create index checklist_responses_item_idx on public.checklist_responses (item_id);
create index checklist_responses_org_idx on public.checklist_responses (organisation_id);
create index corrective_actions_org_status_idx on public.corrective_actions (organisation_id, status);
create index corrective_actions_location_idx on public.corrective_actions (location_id);

create trigger checklist_templates_set_updated_at before update on public.checklist_templates
  for each row execute function private.set_updated_at();

-- Triggers --------------------------------------------------------------------

-- Response integrity: item belongs to the run's version, run still open,
-- author is the caller, device time is plausible, photos stay in the org folder.
create or replace function private.checklist_response_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.checklist_runs;
  v_item public.checklist_items;
begin
  select * into v_run from public.checklist_runs where id = new.run_id;
  select * into v_item from public.checklist_items where id = new.item_id;

  if v_item.version_id is distinct from v_run.version_id then
    raise exception 'This check does not belong to this checklist.' using errcode = 'P0001';
  end if;
  if v_run.status <> 'in_progress' then
    raise exception 'This checklist has already been completed.' using errcode = 'P0001';
  end if;
  if new.responded_at > now() + interval '5 minutes' then
    raise exception 'The device clock looks wrong. Please check the time on this device.' using errcode = 'P0001';
  end if;
  if new.responded_at < now() - interval '72 hours' then
    raise exception 'This entry is too old to record.' using errcode = 'P0001';
  end if;
  if new.photo_path is not null and split_part(new.photo_path, '/', 1) <> new.organisation_id::text then
    raise exception 'Invalid photo.' using errcode = 'P0001';
  end if;

  new.responded_by := (select auth.uid());
  new.received_at := now();
  new.is_out_of_range := v_item.kind in ('number', 'temperature') and new.value_number is not null and (
    (v_item.min_value is not null and new.value_number < v_item.min_value)
    or (v_item.max_value is not null and new.value_number > v_item.max_value)
  );
  return new;
end;
$$;

-- Out-of-range readings open a corrective action and alert managers.
create or replace function private.checklist_response_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.checklist_items;
  v_run public.checklist_runs;
  v_template_name text;
  v_title text;
  v_action uuid;
  v_user uuid;
begin
  if not new.is_out_of_range then
    return new;
  end if;
  select * into v_item from public.checklist_items where id = new.item_id;
  select * into v_run from public.checklist_runs where id = new.run_id;
  select name into v_template_name from public.checklist_templates where id = v_run.template_id;

  v_title := left(format('%s: %s%s outside %s–%s', v_item.label, new.value_number,
    coalesce(v_item.unit, ''), coalesce(v_item.min_value::text, '…'), coalesce(v_item.max_value::text, '…')), 200);

  insert into public.corrective_actions (organisation_id, location_id, source_type, source_id, title, details, created_by)
  values (new.organisation_id, v_run.location_id, 'checklist', new.id, v_title,
          left(format('Recorded during "%s". %s', v_template_name, coalesce(new.comment, '')), 2000), new.responded_by)
  returning id into v_action;

  for v_user in select * from private.members_with_permission(new.organisation_id, 'actions.resolve', v_run.location_id) loop
    perform private.notify(new.organisation_id, v_user, 'corrective_action.created',
      'Out-of-range reading', v_title, '/actions');
  end loop;
  return new;
end;
$$;

-- Completing a run: only in_progress → completed, all required checks answered.
-- Completion time is the latest device time, so offline work is not penalised.
create or replace function private.checklist_run_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_missing int;
begin
  if old.status = 'completed' then
    raise exception 'This checklist has already been completed.' using errcode = 'P0001';
  end if;
  if new.status = 'completed' then
    select count(*) into v_missing
    from public.checklist_items i
    where i.version_id = old.version_id and i.required
      and not exists (
        select 1 from public.checklist_responses r
        where r.run_id = old.id and r.item_id = i.id
          and (r.value_bool is true or r.value_number is not null
               or nullif(btrim(r.value_text), '') is not null or r.photo_path is not null)
      );
    if v_missing > 0 then
      raise exception 'Complete all required checks first (% left).', v_missing using errcode = 'P0001';
    end if;
    new.completed_by := (select auth.uid());
    new.completed_at := coalesce(
      (select max(responded_at) from public.checklist_responses where run_id = old.id), now());
  end if;
  return new;
end;
$$;

-- Resolving a corrective action needs a resolution note; records who and when.
create or replace function private.corrective_action_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'resolved' then
    raise exception 'This corrective action is already resolved.' using errcode = 'P0001';
  end if;
  if new.status = 'resolved' then
    if nullif(btrim(new.resolution), '') is null then
      raise exception 'Describe what was done to resolve it.' using errcode = 'P0001';
    end if;
    new.resolved_by := (select auth.uid());
    new.resolved_at := now();
  end if;
  return new;
end;
$$;

revoke all on function private.checklist_response_before_insert() from public;
revoke all on function private.checklist_response_after_insert() from public;
revoke all on function private.checklist_run_before_update() from public;
revoke all on function private.corrective_action_before_update() from public;

create trigger checklist_responses_before_insert before insert on public.checklist_responses
  for each row execute function private.checklist_response_before_insert();
create trigger checklist_responses_after_insert after insert on public.checklist_responses
  for each row execute function private.checklist_response_after_insert();
create trigger checklist_runs_before_update before update on public.checklist_runs
  for each row execute function private.checklist_run_before_update();
create trigger corrective_actions_before_update before update on public.corrective_actions
  for each row execute function private.corrective_action_before_update();

create trigger checklist_templates_audit after insert or update or delete on public.checklist_templates
  for each row execute function private.audit_row_change('organisation_id');
create trigger checklist_template_versions_audit after insert on public.checklist_template_versions
  for each row execute function private.audit_row_change('organisation_id');
create trigger checklist_runs_audit after insert or update on public.checklist_runs
  for each row execute function private.audit_row_change('organisation_id');
create trigger corrective_actions_audit after insert or update on public.corrective_actions
  for each row execute function private.audit_row_change('organisation_id');

-- Row Level Security --------------------------------------------------------------

alter table public.checklist_templates enable row level security;
alter table public.checklist_template_versions enable row level security;
alter table public.checklist_items enable row level security;
alter table public.checklist_runs enable row level security;
alter table public.checklist_responses enable row level security;
alter table public.corrective_actions enable row level security;

revoke all on public.checklist_templates, public.checklist_template_versions, public.checklist_items,
  public.checklist_runs, public.checklist_responses, public.corrective_actions from anon, authenticated;

grant select on public.checklist_templates, public.checklist_template_versions, public.checklist_items,
  public.checklist_runs, public.checklist_responses, public.corrective_actions to authenticated;
grant insert (organisation_id, location_id, name, description, category, frequency, weekdays, due_time)
  on public.checklist_templates to authenticated;
grant update (location_id, name, description, category, frequency, weekdays, due_time, current_version_id, archived_at)
  on public.checklist_templates to authenticated;
grant insert (organisation_id, template_id, version_no) on public.checklist_template_versions to authenticated;
grant insert (organisation_id, version_id, position, kind, label, required, min_value, max_value, unit, guidance)
  on public.checklist_items to authenticated;
grant insert (id, organisation_id, location_id, template_id, version_id, run_date, is_scheduled)
  on public.checklist_runs to authenticated;
grant update (status) on public.checklist_runs to authenticated;
grant insert (client_id, organisation_id, run_id, item_id, value_bool, value_text, value_number, photo_path,
  comment, responded_at) on public.checklist_responses to authenticated;
grant insert (organisation_id, location_id, title, details, due_at) on public.corrective_actions to authenticated;
grant update (status, resolution) on public.corrective_actions to authenticated;

-- Templates: visible to module members for their locations; managed with checklists.manage.
create policy "Members can view checklist templates"
  on public.checklist_templates for select to authenticated
  using (
    (select private.module_member(organisation_id, 'daily_operations'))
    and (location_id is null or (select private.can_access_location(organisation_id, location_id)))
  );
create policy "Checklist managers can create templates"
  on public.checklist_templates for insert to authenticated
  with check (
    (select private.module_member(organisation_id, 'daily_operations'))
    and (select private.has_permission(organisation_id, 'checklists.manage'))
    and (location_id is null or (select private.can_access_location(organisation_id, location_id)))
  );
create policy "Checklist managers can update templates"
  on public.checklist_templates for update to authenticated
  using ((select private.module_member(organisation_id, 'daily_operations'))
         and (select private.has_permission(organisation_id, 'checklists.manage')))
  with check (
    (select private.has_permission(organisation_id, 'checklists.manage'))
    and (location_id is null or (select private.can_access_location(organisation_id, location_id)))
  );

-- Versions and items: readable with their template; insert-only (immutable).
create policy "Members can view template versions"
  on public.checklist_template_versions for select to authenticated
  using ((select private.module_member(organisation_id, 'daily_operations')));
create policy "Checklist managers can add template versions"
  on public.checklist_template_versions for insert to authenticated
  with check ((select private.module_member(organisation_id, 'daily_operations'))
              and (select private.has_permission(organisation_id, 'checklists.manage')));
create policy "Members can view checklist items"
  on public.checklist_items for select to authenticated
  using ((select private.module_member(organisation_id, 'daily_operations')));
create policy "Checklist managers can add items to new versions"
  on public.checklist_items for insert to authenticated
  with check (
    (select private.module_member(organisation_id, 'daily_operations'))
    and (select private.has_permission(organisation_id, 'checklists.manage'))
    -- only while the version is not yet in use
    and not exists (select 1 from public.checklist_runs r where r.version_id = checklist_items.version_id)
  );

-- Runs and responses: location-scoped; completed with checklists.complete.
create policy "Members can view runs at their locations"
  on public.checklist_runs for select to authenticated
  using ((select private.module_member(organisation_id, 'daily_operations'))
         and (select private.can_access_location(organisation_id, location_id)));
create policy "Staff can start runs at their locations"
  on public.checklist_runs for insert to authenticated
  with check (
    (select private.module_member(organisation_id, 'daily_operations'))
    and (select private.has_permission(organisation_id, 'checklists.complete'))
    and (select private.can_access_location(organisation_id, location_id))
  );
create policy "Staff can complete runs at their locations"
  on public.checklist_runs for update to authenticated
  using ((select private.module_member(organisation_id, 'daily_operations'))
         and (select private.has_permission(organisation_id, 'checklists.complete'))
         and (select private.can_access_location(organisation_id, location_id)))
  with check ((select private.has_permission(organisation_id, 'checklists.complete')));

create policy "Members can view responses for visible runs"
  on public.checklist_responses for select to authenticated
  using (exists (select 1 from public.checklist_runs r where r.id = run_id));
create policy "Staff can record responses on visible runs"
  on public.checklist_responses for insert to authenticated
  with check (
    (select private.has_permission(organisation_id, 'checklists.complete'))
    and exists (select 1 from public.checklist_runs r where r.id = run_id)
  );

-- Corrective actions: visible to members for their locations; resolved with actions.resolve.
create policy "Members can view corrective actions"
  on public.corrective_actions for select to authenticated
  using ((select private.is_org_member(organisation_id))
         and (location_id is null or (select private.can_access_location(organisation_id, location_id))));
create policy "Staff can raise corrective actions"
  on public.corrective_actions for insert to authenticated
  with check (
    ((select private.has_permission(organisation_id, 'actions.resolve'))
     or (select private.has_permission(organisation_id, 'checklists.complete'))
     or (select private.has_permission(organisation_id, 'handovers.write')))
    and (location_id is null or (select private.can_access_location(organisation_id, location_id)))
  );
create policy "Managers can resolve corrective actions"
  on public.corrective_actions for update to authenticated
  using ((select private.has_permission(organisation_id, 'actions.resolve'))
         and (location_id is null or (select private.can_access_location(organisation_id, location_id))))
  with check ((select private.has_permission(organisation_id, 'actions.resolve')));

-- RPC: save a template and publish its items as a new immutable version (atomic).
-- SECURITY INVOKER: every insert is checked by the policies above.
create or replace function public.save_checklist_template(
  p_organisation_id uuid,
  p_template_id uuid,
  p_location_id uuid,
  p_name text,
  p_description text,
  p_category text,
  p_frequency text,
  p_weekdays smallint[],
  p_due_time time,
  p_items jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_template uuid := p_template_id;
  v_version uuid;
  v_next int;
  v_item jsonb;
  v_pos int := 0;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one check.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_items) > 100 then
    raise exception 'A checklist can have up to 100 checks.' using errcode = 'P0001';
  end if;

  if v_template is null then
    insert into public.checklist_templates
      (organisation_id, location_id, name, description, category, frequency, weekdays, due_time)
    values (p_organisation_id, p_location_id, btrim(p_name), nullif(btrim(p_description), ''), p_category,
            p_frequency, p_weekdays, p_due_time)
    returning id into v_template;
  else
    update public.checklist_templates
      set location_id = p_location_id, name = btrim(p_name), description = nullif(btrim(p_description), ''),
          category = p_category, frequency = p_frequency, weekdays = p_weekdays, due_time = p_due_time
      where id = v_template and organisation_id = p_organisation_id;
    if not found then
      raise exception 'Checklist not found.' using errcode = 'P0001';
    end if;
  end if;

  select coalesce(max(version_no), 0) + 1 into v_next
  from public.checklist_template_versions where template_id = v_template;

  insert into public.checklist_template_versions (organisation_id, template_id, version_no)
  values (p_organisation_id, v_template, v_next)
  returning id into v_version;

  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into public.checklist_items
      (organisation_id, version_id, position, kind, label, required, min_value, max_value, unit, guidance)
    values (
      p_organisation_id, v_version, v_pos,
      v_item ->> 'kind', btrim(v_item ->> 'label'),
      coalesce((v_item ->> 'required')::boolean, true),
      nullif(v_item ->> 'min', '')::numeric, nullif(v_item ->> 'max', '')::numeric,
      nullif(btrim(coalesce(v_item ->> 'unit', '')), ''), nullif(btrim(coalesce(v_item ->> 'guidance', '')), '')
    );
    v_pos := v_pos + 1;
  end loop;

  update public.checklist_templates set current_version_id = v_version where id = v_template;
  return v_template;
end;
$$;

revoke all on function public.save_checklist_template(uuid, uuid, uuid, text, text, text, text, smallint[], time, jsonb) from public, anon;
grant execute on function public.save_checklist_template(uuid, uuid, uuid, text, text, text, text, smallint[], time, jsonb) to authenticated;

-- Today's checklists for the caller (RLS applies): due, started or completed.
create or replace function public.todays_checklists(p_organisation_id uuid)
returns table (
  template_id uuid, template_name text, category text, location_id uuid, location_name text,
  due_time time, run_id uuid, run_status text, is_overdue boolean, version_id uuid
)
language sql
stable
security invoker
set search_path = ''
as $$
  with today as (
    select private.org_today(p_organisation_id) as d,
           (now() at time zone coalesce(o.timezone, 'Europe/London'))::time as t
    from public.organisations o where o.id = p_organisation_id
  )
  select t.id, t.name, t.category, l.id, l.name, t.due_time, r.id, r.status,
         (r.status is distinct from 'completed' and t.due_time is not null and today.t > t.due_time),
         t.current_version_id
  from public.checklist_templates t
  cross join today
  join public.locations l
    on l.organisation_id = t.organisation_id and l.archived_at is null
   and (t.location_id is null or t.location_id = l.id)
  left join public.checklist_runs r
    on r.template_id = t.id and r.location_id = l.id and r.run_date = today.d and r.is_scheduled
  where t.organisation_id = p_organisation_id
    and t.archived_at is null
    and t.current_version_id is not null
    and t.frequency in ('daily', 'weekly')
    and extract(isodow from today.d)::smallint = any (t.weekdays)
  order by t.due_time nulls last, t.name, l.name;
$$;

revoke all on function public.todays_checklists(uuid) from public, anon;
grant execute on function public.todays_checklists(uuid) to authenticated;
