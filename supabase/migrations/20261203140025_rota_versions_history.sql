-- Rota R2/R3: draft saving, published versions, edit history, validation rules
-- and recorded overrides.
--
-- * Editing a published shift no longer tells anyone straight away. The shift
--   keeps the version people last saw (published_version) and is marked
--   "changed since published" until the manager publishes changes; only then are
--   the people affected told. The same goes for shifts taken off the rota.
-- * Taking a shift off the rota keeps a full copy in shift_history (which cannot
--   be changed); unannounced removals can be restored by reverting.
-- * rota_publications keeps a read-only snapshot of every publication.
-- * rota_settings.validation_rules sets, per check, whether it blocks, needs a
--   recorded override (rota.override), only warns, or is off.
-- * apply_rota_changes() saves a reviewed set of changes in one transaction
--   under the manager's own RLS; revert_rota_week() undoes unpublished edits.

-- Permissions --------------------------------------------------------------------
insert into public.permissions (key, module_key, description) values
  ('rota.override', 'rota', 'Save or publish a rota despite checks that allow an override (each override is recorded)'),
  ('rota.lock', 'rota', 'Lock and unlock rota weeks');

insert into public.role_template_permissions (role_key, permission_key)
select r.role_key, k.key
from (values
  ('owner', array['rota.override','rota.lock']),
  ('admin', array['rota.override','rota.lock']),
  ('general_manager', array['rota.override','rota.lock'])
) as r(role_key, keys)
cross join lateral unnest(r.keys) as k(key);

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key in ('rota.override', 'rota.lock')
on conflict do nothing;

-- Shift versions ---------------------------------------------------------------------
alter table public.shifts
  add column changed_since_publish boolean not null default false,
  add column published_version jsonb,
  add column previous_version jsonb,
  add column required_skill_id uuid,
  add constraint shifts_required_skill_fkey foreign key (required_skill_id, organisation_id)
    references public.skills (id, organisation_id) on delete set null (required_skill_id);
create index shifts_required_skill_idx on public.shifts (required_skill_id) where required_skill_id is not null;
grant insert (required_skill_id), update (required_skill_id) on public.shifts to authenticated;

-- The fields people see on a shift; used to tell whether it changed since publishing.
create or replace function private.shift_version(s public.shifts)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'membership_id', s.membership_id, 'location_id', s.location_id, 'department_id', s.department_id,
    'starts_at', s.starts_at, 'ends_at', s.ends_at, 'break_minutes', s.break_minutes,
    'break_start', s.break_start, 'role_label', s.role_label, 'notes', s.notes,
    'is_training', s.is_training, 'required_skill_id', s.required_skill_id);
$$;

create or replace function private.shift_track_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('fbhub.rota_restore', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.published_version := null;
    new.previous_version := null;
    new.changed_since_publish := false;
    return new;
  end if;
  -- Claims and swaps are announced by their own flows: the published version follows them.
  if coalesce(current_setting('fbhub.rota_quiet', true), '') = 'on' and new.status = 'published' then
    new.published_version := private.shift_version(new);
  end if;
  if new.published_version is not null then
    new.changed_since_publish := private.shift_version(new) is distinct from new.published_version;
  end if;
  return new;
end;
$$;
create trigger shifts_track_changes before insert or update on public.shifts
  for each row execute function private.shift_track_changes();

-- Restoring a removed shift keeps its published status.
do $patch$
declare
  v_def text := pg_get_functiondef('private.shift_before_write()'::regprocedure);
  v_old text := E'  if tg_op = ''INSERT'' then\n    new.status := ''draft'';';
  v_new text := E'  if tg_op = ''INSERT'' and coalesce(current_setting(''fbhub.rota_restore'', true), '''') <> ''on'' then\n    new.status := ''draft'';';
begin
  if position('fbhub.rota_restore' in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception 'shift_before_write() has changed; patch it by hand'; end if;
  execute replace(v_def, v_old, v_new);
end;
$patch$;

-- Approving a claim is announced by the claim decision: keep the published version in step.
do $patch$
declare
  v_def text := pg_get_functiondef('private.shift_claim_after_write()'::regprocedure);
  v_old text := E'    update public.shifts set membership_id = new.membership_id where id = new.shift_id;';
  v_new text := E'    perform set_config(''fbhub.rota_quiet'', ''on'', true);\n    update public.shifts set membership_id = new.membership_id where id = new.shift_id;\n    perform set_config(''fbhub.rota_quiet'', '''', true);';
begin
  if position('fbhub.rota_quiet' in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception 'shift_claim_after_write() has changed; patch it by hand'; end if;
  execute replace(v_def, v_old, v_new);
end;
$patch$;

-- Changes to published shifts are announced when the manager publishes them.
create or replace function private.shift_after_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  return coalesce(new, old);
end;
$$;

-- Edit history ---------------------------------------------------------------------
create table public.shift_history (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  shift_id uuid not null,
  action text not null check (action in ('created', 'changed', 'cancelled', 'restored', 'reverted')),
  before jsonb,
  after jsonb,
  membership_id uuid,
  shift_starts_at timestamptz not null,
  was_published boolean not null default false,
  changed_by uuid default auth.uid() references auth.users (id) on delete set null,
  changed_at timestamptz not null default now(),
  announced_at timestamptz,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index shift_history_week_idx on public.shift_history (organisation_id, location_id, shift_starts_at);
create index shift_history_shift_idx on public.shift_history (shift_id);
create index shift_history_member_idx on public.shift_history (membership_id);
create index shift_history_changed_by_idx on public.shift_history (changed_by);
create index shift_history_unannounced_idx on public.shift_history (location_id, shift_starts_at)
  where action = 'cancelled' and announced_at is null;

create or replace function private.shift_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_action text := nullif(current_setting('fbhub.rota_action', true), '');
begin
  if tg_op = 'INSERT' then
    insert into public.shift_history (organisation_id, location_id, shift_id, action, after, membership_id, shift_starts_at, was_published)
    values (new.organisation_id, new.location_id, new.id,
            case when coalesce(current_setting('fbhub.rota_restore', true), '') = 'on' then 'restored' else 'created' end,
            private.shift_version(new), new.membership_id, new.starts_at, new.status = 'published');
  elsif tg_op = 'UPDATE' then
    if private.shift_version(old) is distinct from private.shift_version(new) then
      insert into public.shift_history (organisation_id, location_id, shift_id, action, before, after, membership_id, shift_starts_at, was_published)
      values (new.organisation_id, new.location_id, new.id, coalesce(v_action, 'changed'),
              private.shift_version(old), private.shift_version(new), coalesce(new.membership_id, old.membership_id),
              new.starts_at, old.status = 'published');
    end if;
  else
    insert into public.shift_history (organisation_id, location_id, shift_id, action, before, membership_id, shift_starts_at, was_published, announced_at)
    values (old.organisation_id, old.location_id, old.id, coalesce(v_action, 'cancelled'),
            private.shift_version(old) || jsonb_build_object('status', old.status, 'published_at', old.published_at,
              'published_version', old.published_version, 'previous_version', old.previous_version),
            coalesce(old.published_version ->> 'membership_id', old.membership_id::text)::uuid, old.starts_at,
            old.status = 'published',
            -- Only removals people already saw need announcing at the next publication.
            case when old.status = 'published' and coalesce(v_action, '') <> 'reverted' then null else now() end);
  end if;
  return coalesce(new, old);
end;
$$;
create trigger shifts_log after insert or update or delete on public.shifts
  for each row execute function private.shift_log();

alter table public.shift_history enable row level security;
revoke all on public.shift_history from public, anon, authenticated;
grant select on public.shift_history to authenticated;
create policy "Rota managers see the edit history at their properties; people see their announced removals"
  on public.shift_history for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and (
      (coalesce(organisation_id in (select private.rls_permission_orgs('rota.manage')), false)
       and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
            or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false)))
      or (action = 'cancelled' and was_published and announced_at is not null
          and coalesce((organisation_id, membership_id) in (select a.organisation_id, a.membership_id from private.rls_my_memberships() a), false))
    )
  );

-- Publications -------------------------------------------------------------------------
create table public.rota_publications (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  week_start date not null,
  published_by uuid default auth.uid() references auth.users (id) on delete set null,
  published_at timestamptz not null default now(),
  new_count int not null default 0,
  changed_count int not null default 0,
  cancelled_count int not null default 0,
  snapshot jsonb not null default '[]'::jsonb,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index rota_publications_week_idx on public.rota_publications (organisation_id, location_id, week_start);
create index rota_publications_by_idx on public.rota_publications (published_by);
alter table public.rota_publications enable row level security;
revoke all on public.rota_publications from public, anon, authenticated;
grant select on public.rota_publications to authenticated;
create policy "Rota managers see publications at their properties"
  on public.rota_publications for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('rota.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );

-- Validation rules ------------------------------------------------------------------------
create or replace function private.valid_rota_rules(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p) = 'object'
    and not exists (
      select 1 from jsonb_each_text(p) e
      where e.key not in ('on_leave', 'unavailable', 'day_off', 'rest_between', 'break', 'weekly_rest',
                          'over_48_week', 'average_48', 'skills', 'understaffed', 'over_contract', 'blackout')
         or e.value not in ('block', 'override', 'warn', 'off'));
$$;

alter table public.rota_settings
  add column validation_rules jsonb not null default
    '{"on_leave":"override","unavailable":"warn","day_off":"warn","rest_between":"override","break":"warn","weekly_rest":"override","over_48_week":"warn","average_48":"override","skills":"warn","understaffed":"warn","over_contract":"warn","blackout":"override"}'::jsonb
    check (private.valid_rota_rules(validation_rules));
grant insert (validation_rules), update (validation_rules) on public.rota_settings to authenticated;

-- Overrides ---------------------------------------------------------------------------------
create table public.rota_overrides (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  shift_id uuid,
  membership_id uuid,
  shift_date date,
  rule text not null check (rule in ('on_leave', 'unavailable', 'day_off', 'rest_between', 'break', 'weekly_rest',
                                     'over_48_week', 'average_48', 'skills', 'understaffed', 'over_contract', 'blackout')),
  detail text check (detail is null or char_length(detail) <= 300),
  reason text not null check (char_length(btrim(reason)) between 3 and 300),
  context text not null check (context in ('save', 'publish')),
  overridden_by uuid not null default auth.uid() references auth.users (id) on delete set null,
  overridden_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete set null (membership_id)
);
create index rota_overrides_org_idx on public.rota_overrides (organisation_id, location_id, overridden_at desc);
create index rota_overrides_by_idx on public.rota_overrides (overridden_by);
create index rota_overrides_member_idx on public.rota_overrides (membership_id);
alter table public.rota_overrides enable row level security;
revoke all on public.rota_overrides from public, anon, authenticated;
grant select on public.rota_overrides to authenticated;
grant insert (organisation_id, location_id, shift_id, membership_id, shift_date, rule, detail, reason, context)
  on public.rota_overrides to authenticated;
-- No update or delete: an override record is permanent.
create policy "Rota managers see overrides at their properties"
  on public.rota_overrides for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('rota.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
create policy "People allowed to override record overrides at their properties"
  on public.rota_overrides for insert to authenticated
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('rota.override')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );

-- Saving reviewed changes (one transaction, the caller's own RLS) -----------------------------
create or replace function public.apply_rota_changes(p_org uuid, p_ops jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v jsonb;
  v_id uuid;
  v_n int := 0;
  v_ids jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(p_ops) <> 'array' or jsonb_array_length(p_ops) > 500 then
    raise exception 'Too many changes at once.' using errcode = 'P0001';
  end if;
  for v in select * from jsonb_array_elements(p_ops) loop
    v_id := null;
    case v ->> 'op'
      when 'update' then
        update public.shifts set
          membership_id = nullif(v ->> 'membership_id', '')::uuid,
          department_id = nullif(v ->> 'department_id', '')::uuid,
          starts_at = (v ->> 'starts_at')::timestamptz,
          ends_at = (v ->> 'ends_at')::timestamptz,
          break_minutes = (v ->> 'break_minutes')::int,
          break_start = nullif(v ->> 'break_start', '')::time,
          role_label = nullif(v ->> 'role_label', ''),
          notes = nullif(v ->> 'notes', ''),
          is_training = coalesce((v ->> 'is_training')::boolean, false),
          required_skill_id = nullif(v ->> 'required_skill_id', '')::uuid
        where id = (v ->> 'id')::uuid and organisation_id = p_org;
        if not found then
          raise exception 'A shift you changed is no longer on the rota. Refresh and try again.' using errcode = 'P0001';
        end if;
        v_id := (v ->> 'id')::uuid;
      when 'insert' then
        insert into public.shifts (organisation_id, location_id, membership_id, department_id, starts_at, ends_at,
                                   break_minutes, break_start, role_label, notes, is_training, required_skill_id)
        values (p_org, (v ->> 'location_id')::uuid, nullif(v ->> 'membership_id', '')::uuid,
                nullif(v ->> 'department_id', '')::uuid, (v ->> 'starts_at')::timestamptz, (v ->> 'ends_at')::timestamptz,
                coalesce((v ->> 'break_minutes')::int, 0), nullif(v ->> 'break_start', '')::time,
                nullif(v ->> 'role_label', ''), nullif(v ->> 'notes', ''),
                coalesce((v ->> 'is_training')::boolean, false), nullif(v ->> 'required_skill_id', '')::uuid)
        returning id into v_id;
      when 'cancel' then
        delete from public.shifts where id = (v ->> 'id')::uuid and organisation_id = p_org returning id into v_id;
        if v_id is null then
          raise exception 'A shift you removed is no longer on the rota. Refresh and try again.' using errcode = 'P0001';
        end if;
      when 'day_off' then
        if coalesce((v ->> 'off')::boolean, true) then
          insert into public.rota_days_off (organisation_id, membership_id, day)
          values (p_org, (v ->> 'membership_id')::uuid, (v ->> 'day')::date)
          on conflict (membership_id, day) do nothing;
        else
          delete from public.rota_days_off
          where organisation_id = p_org and membership_id = (v ->> 'membership_id')::uuid and day = (v ->> 'day')::date;
        end if;
        v_id := null;
      when 'leave' then
        v_id := public.record_leave(p_org, (v ->> 'membership_id')::uuid, (v ->> 'type_id')::uuid,
                                    (v ->> 'starts_on')::date, (v ->> 'ends_on')::date, null, null);
        delete from public.rota_days_off
        where organisation_id = p_org and membership_id = (v ->> 'membership_id')::uuid
          and day between (v ->> 'starts_on')::date and (v ->> 'ends_on')::date;
      else
        raise exception 'Unknown change.' using errcode = '22023';
    end case;
    v_n := v_n + 1;
    v_ids := v_ids || to_jsonb(v_id);
  end loop;
  return jsonb_build_object('applied', v_n, 'ids', v_ids);
end;
$$;
revoke all on function public.apply_rota_changes(uuid, jsonb) from public, anon;
grant execute on function public.apply_rota_changes(uuid, jsonb) to authenticated;

-- Publishing: new shifts, changes and removals, with a snapshot -------------------------------
create or replace function public.publish_rota(p_organisation_id uuid, p_location_id uuid, p_week_start date)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_from timestamptz;
  v_to timestamptz;
  v_new int := 0;
  v_changed int := 0;
  v_cancelled int := 0;
  v_location text;
  r record;
  v_user uuid;
  v_when text;
begin
  if not (private.module_member(p_organisation_id, 'rota')
          and private.has_permission(p_organisation_id, 'rota.manage')
          and private.can_access_location(p_organisation_id, p_location_id)) then
    raise exception 'You cannot publish this rota.' using errcode = '42501';
  end if;
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_organisation_id;
  v_from := (p_week_start::timestamp) at time zone v_tz;
  v_to := ((p_week_start + 7)::timestamp) at time zone v_tz;
  select name into v_location from public.locations where id = p_location_id;

  -- Changed published shifts: tell the people affected, then make this the published version.
  for r in
    select s.* from public.shifts s
    where s.organisation_id = p_organisation_id and s.location_id = p_location_id
      and s.status = 'published' and s.changed_since_publish
      and s.starts_at >= v_from and s.starts_at < v_to
      and private.can_manage_department(p_organisation_id, p_location_id, s.department_id)
  loop
    v_when := to_char(r.starts_at at time zone v_tz, 'Dy DD/MM HH24:MI') || '–' || to_char(r.ends_at at time zone v_tz, 'HH24:MI');
    if r.membership_id is not null then
      select user_id into v_user from public.memberships where id = r.membership_id;
      perform private.notify(p_organisation_id, v_user, 'shift.changed', 'Your shift has changed: ' || v_when, '', '/rota/me');
    end if;
    if (r.published_version ->> 'membership_id') is not null
       and (r.published_version ->> 'membership_id')::uuid is distinct from r.membership_id then
      select user_id into v_user from public.memberships where id = (r.published_version ->> 'membership_id')::uuid;
      perform private.notify(p_organisation_id, v_user, 'shift.removed',
        'A shift has been taken off your rota: ' || to_char((r.published_version ->> 'starts_at')::timestamptz at time zone v_tz, 'Dy DD/MM HH24:MI'),
        '', '/rota/me');
    end if;
    update public.shifts set previous_version = published_version, published_version = private.shift_version(shifts),
           published_at = now()
    where id = r.id;
    v_changed := v_changed + 1;
  end loop;

  -- Removed shifts people had seen.
  for r in
    select h.* from public.shift_history h
    where h.organisation_id = p_organisation_id and h.location_id = p_location_id
      and h.action = 'cancelled' and h.was_published and h.announced_at is null
      and h.shift_starts_at >= v_from and h.shift_starts_at < v_to
      and private.can_manage_department(p_organisation_id, p_location_id, nullif(h.before ->> 'department_id', '')::uuid)
  loop
    if r.membership_id is not null then
      select user_id into v_user from public.memberships where id = r.membership_id;
      perform private.notify(p_organisation_id, v_user, 'shift.removed',
        'A shift has been taken off your rota: ' || to_char(r.shift_starts_at at time zone v_tz, 'Dy DD/MM HH24:MI'),
        '', '/rota/me');
    end if;
    update public.shift_history set announced_at = now() where id = r.id;
    v_cancelled := v_cancelled + 1;
  end loop;

  -- New shifts.
  with published as (
    update public.shifts s set status = 'published', published_at = now(),
           published_version = private.shift_version(s), previous_version = null
    where s.organisation_id = p_organisation_id and s.location_id = p_location_id
      and s.status = 'draft' and s.starts_at >= v_from and s.starts_at < v_to
      and private.can_manage_department(p_organisation_id, p_location_id, s.department_id)
    returning s.membership_id
  )
  select count(*) into v_new from published;

  for v_user in
    select distinct m.user_id
    from public.shifts s join public.memberships m on m.id = s.membership_id
    where s.organisation_id = p_organisation_id and s.location_id = p_location_id
      and s.status = 'published' and s.published_at = now() and s.previous_version is null
      and s.starts_at >= v_from and s.starts_at < v_to
  loop
    perform private.notify(p_organisation_id, v_user, 'rota.published',
      format('Your rota for the week of %s is out · %s', to_char(p_week_start, 'DD/MM'), v_location),
      '', '/rota/me');
  end loop;

  if v_new + v_changed + v_cancelled > 0 then
    insert into public.rota_publications (organisation_id, location_id, week_start, new_count, changed_count, cancelled_count, snapshot)
    select p_organisation_id, p_location_id, p_week_start, v_new, v_changed, v_cancelled,
           coalesce(jsonb_agg(private.shift_version(s) || jsonb_build_object('id', s.id) order by s.starts_at), '[]'::jsonb)
    from public.shifts s
    where s.organisation_id = p_organisation_id and s.location_id = p_location_id
      and s.status = 'published' and s.starts_at >= v_from and s.starts_at < v_to;
  end if;
  return v_new + v_changed + v_cancelled;
end;
$$;

-- Reverting unpublished edits ----------------------------------------------------------------
create or replace function public.revert_rota_week(p_organisation_id uuid, p_location_id uuid, p_week_start date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_from timestamptz;
  v_to timestamptz;
  r record;
  v_restored int := 0;
  v_reverted int := 0;
  v_drafts int := 0;
  pv jsonb;
begin
  if not (private.module_member(p_organisation_id, 'rota')
          and private.has_permission(p_organisation_id, 'rota.manage')
          and private.can_access_location(p_organisation_id, p_location_id)) then
    raise exception 'You cannot change this rota.' using errcode = '42501';
  end if;
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_organisation_id;
  v_from := (p_week_start::timestamp) at time zone v_tz;
  v_to := ((p_week_start + 7)::timestamp) at time zone v_tz;
  perform set_config('fbhub.rota_action', 'reverted', true);

  -- Changed published shifts go back to their published version.
  for r in
    select s.id, s.published_version from public.shifts s
    where s.organisation_id = p_organisation_id and s.location_id = p_location_id
      and s.status = 'published' and s.changed_since_publish
      and s.starts_at >= v_from and s.starts_at < v_to
      and private.can_manage_department(p_organisation_id, p_location_id, s.department_id)
  loop
    pv := r.published_version;
    update public.shifts set
      membership_id = nullif(pv ->> 'membership_id', '')::uuid,
      department_id = nullif(pv ->> 'department_id', '')::uuid,
      starts_at = (pv ->> 'starts_at')::timestamptz, ends_at = (pv ->> 'ends_at')::timestamptz,
      break_minutes = (pv ->> 'break_minutes')::int, break_start = nullif(pv ->> 'break_start', '')::time,
      role_label = pv ->> 'role_label', notes = pv ->> 'notes',
      is_training = coalesce((pv ->> 'is_training')::boolean, false),
      required_skill_id = nullif(pv ->> 'required_skill_id', '')::uuid
    where id = r.id;
    v_reverted := v_reverted + 1;
  end loop;

  -- Drafts that were never published come off (kept in the history).
  with gone as (
    delete from public.shifts s
    where s.organisation_id = p_organisation_id and s.location_id = p_location_id
      and s.status = 'draft' and s.starts_at >= v_from and s.starts_at < v_to
      and private.can_manage_department(p_organisation_id, p_location_id, s.department_id)
    returning 1
  )
  select count(*) into v_drafts from gone;

  -- Published shifts taken off but not yet announced come back.
  perform set_config('fbhub.rota_restore', 'on', true);
  for r in
    select h.* from public.shift_history h
    where h.organisation_id = p_organisation_id and h.location_id = p_location_id
      and h.action = 'cancelled' and h.was_published and h.announced_at is null
      and h.shift_starts_at >= v_from and h.shift_starts_at < v_to
      and private.can_manage_department(p_organisation_id, p_location_id, nullif(h.before ->> 'department_id', '')::uuid)
  loop
    pv := coalesce(r.before -> 'published_version', r.before);
    insert into public.shifts (id, organisation_id, location_id, membership_id, department_id, starts_at, ends_at,
                               break_minutes, break_start, role_label, notes, is_training, required_skill_id,
                               status, published_at, published_version, previous_version)
    values (r.shift_id, p_organisation_id, p_location_id, nullif(pv ->> 'membership_id', '')::uuid,
            nullif(pv ->> 'department_id', '')::uuid, (pv ->> 'starts_at')::timestamptz, (pv ->> 'ends_at')::timestamptz,
            (pv ->> 'break_minutes')::int, nullif(pv ->> 'break_start', '')::time, pv ->> 'role_label', pv ->> 'notes',
            coalesce((pv ->> 'is_training')::boolean, false), nullif(pv ->> 'required_skill_id', '')::uuid,
            'published', (r.before ->> 'published_at')::timestamptz, pv, r.before -> 'previous_version');
    update public.shift_history set announced_at = now() where id = r.id;
    v_restored := v_restored + 1;
  end loop;
  perform set_config('fbhub.rota_restore', '', true);
  perform set_config('fbhub.rota_action', '', true);
  return jsonb_build_object('reverted', v_reverted, 'drafts', v_drafts, 'restored', v_restored);
end;
$$;
revoke all on function public.revert_rota_week(uuid, uuid, date) from public, anon;
grant execute on function public.revert_rota_week(uuid, uuid, date) to authenticated;

-- Existing published shifts start with their current version as the published one
-- (a one-off backfill: no audit rows, no re-validation of old shifts).
alter table public.shifts disable trigger shifts_audit;
alter table public.shifts disable trigger shifts_before_write;
update public.shifts set published_version = private.shift_version(shifts)
where status = 'published' and published_version is null;
alter table public.shifts enable trigger shifts_before_write;
alter table public.shifts enable trigger shifts_audit;
