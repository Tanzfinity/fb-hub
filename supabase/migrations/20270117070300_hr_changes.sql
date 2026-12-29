-- Taventra Hub · HR plan: a change that affects people, such as redundancies or a new structure (plan "HR: the 7 pillars", task 22).
-- The same bar as a case (SECURITY.md 1az): only somebody listed on the plan can open it, with hr.cases, two-step sign-in and the property,
-- and never somebody it affects. For everybody else a plan that is not theirs and a plan that never was are the same answer. No notice says
-- what it is about; nothing goes to the HR access log or the audit log; the plan keeps its own log.

create table private.hr_changes (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid references public.locations (id) on delete set null,     -- empty: the whole business
  kind text not null check (kind in ('redundancy', 'new_structure', 'transfer', 'hours_or_terms', 'moving', 'other')),
  title text check (char_length(title) between 2 and 120),
  state text not null default 'open' check (state in ('open', 'closed')),
  opened_on date not null,
  closed_on date,
  people_here integer check (people_here between 0 and 100000),             -- at one workplace, within 90 days
  people_whole integer check (people_whole between 0 and 100000),           -- in the whole business
  starts_on date,                                                           -- consultation starts
  first_on date,                                                            -- the first day somebody would leave
  version integer not null default 1,
  keep_months integer check (keep_months between 1 and 120),
  check ((state = 'closed') = (closed_on is not null)),
  check (people_whole >= people_here)
);
comment on column private.hr_changes.keep_months is 'The least time this closed plan is kept: set when the business changes the time for plans.';
create index hr_changes_org_idx on private.hr_changes (organisation_id);
create index hr_changes_location_idx on private.hr_changes (location_id);

create table private.hr_changes_people (
  id uuid primary key default gen_random_uuid(),
  change_id uuid not null references private.hr_changes (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid,
  name text not null check (char_length(name) between 1 and 120)
);
create unique index hr_changes_people_user_idx on private.hr_changes_people (change_id, user_id) where user_id is not null;
create index hr_changes_people_change_idx on private.hr_changes_people (change_id);
create index hr_changes_people_org_idx on private.hr_changes_people (organisation_id);

create table private.hr_changes_handlers (
  id uuid primary key default gen_random_uuid(),
  change_id uuid not null references private.hr_changes (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null,
  name text not null,
  added_on date not null,
  removed_on date
);
create unique index hr_changes_handlers_now_idx on private.hr_changes_handlers (change_id, user_id) where removed_on is null;
create index hr_changes_handlers_org_idx on private.hr_changes_handlers (organisation_id);
create index hr_changes_handlers_user_idx on private.hr_changes_handlers (user_id) where removed_on is null;

create table private.hr_changes_steps (
  id uuid primary key default gen_random_uuid(),
  change_id uuid not null references private.hr_changes (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  position integer not null,
  key text check (key in ('reasons', 'solicitor', 'representatives', 'rps', 'meetings')),
  title text check (char_length(title) between 2 and 120),                  -- empty: the page's own words for the key
  on_date date,
  done boolean not null default false,
  check (key is not null or title is not null)
);
create index hr_changes_steps_change_idx on private.hr_changes_steps (change_id, position);
create index hr_changes_steps_org_idx on private.hr_changes_steps (organisation_id);

create table private.hr_changes_notes (
  id uuid primary key default gen_random_uuid(),
  change_id uuid not null references private.hr_changes (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  body text not null check (char_length(body) between 2 and 8000),
  by_name text not null,
  at timestamptz not null default clock_timestamp()
);
create index hr_changes_notes_change_idx on private.hr_changes_notes (change_id, at);
create index hr_changes_notes_org_idx on private.hr_changes_notes (organisation_id);

create table private.hr_changes_log (
  id uuid primary key default gen_random_uuid(),                            -- no shared number: it would count other plans
  change_id uuid not null references private.hr_changes (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  actor_id uuid not null,
  actor_name text not null,
  action text not null check (action in ('created', 'opened', 'saved', 'person_added', 'person_removed', 'handler_added', 'handler_removed',
    'step_saved', 'step_removed', 'note_added', 'closed', 'opened_again', 'hold_started', 'hold_ended')),
  detail text,
  at timestamptz not null default clock_timestamp()
);
create index hr_changes_log_change_idx on private.hr_changes_log (change_id, at);
create index hr_changes_log_org_idx on private.hr_changes_log (organisation_id);

-- The rules on collective consultation in Great Britain, each from its day. When a day or number is published, a new migration changes the row.
create table private.hr_changes_rules (
  from_day date primary key,
  exact boolean not null,                     -- false: the law gives a month, not yet a day
  least integer not null,                     -- at one workplace, within 90 days
  large integer not null,
  days integer not null,
  days_large integer not null,
  whole_business boolean not null,            -- the count of the whole business matters as well
  whole_least integer,                        -- empty: not published
  source text not null,
  checked_on date not null
);
insert into private.hr_changes_rules values
  ('2013-04-06', true, 20, 100, 30, 45, false, null, 'https://www.gov.uk/staff-redundant/redundancy-consultations', '2026-12-29'),
  ('2027-04-01', false, 20, 100, 30, 45, true, null, 'https://www.acas.org.uk/employment-rights-act-2025', '2026-12-29');

do $$
declare t text;
begin
  foreach t in array '{hr_changes,hr_changes_people,hr_changes_handlers,hr_changes_steps,hr_changes_notes,hr_changes_log,hr_changes_rules}'::text[] loop
    execute format('alter table private.%I enable row level security', t);
    execute format('revoke all on private.%I from public, anon, authenticated', t);
  end loop;
end;
$$;

-- ── The gate ──
create function private.hr_changes_can_open(p_change uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.hr_changes c
    join private.hr_changes_handlers h on h.change_id = c.id and h.user_id = (select auth.uid()) and h.removed_on is null
    where c.id = p_change
      and not exists (select 1 from private.hr_changes_people p where p.change_id = c.id and p.user_id = (select auth.uid()))
      and private.hr_can(c.organisation_id, 'hr.cases')
      and (select auth.uid()) in (select private.hr_case_able(c.organisation_id, c.location_id)));
$$;

create function private.hr_changes_get(p_change uuid, p_write boolean)
returns private.hr_changes
language plpgsql security definer set search_path = '' as $$
declare c private.hr_changes;
begin
  if p_change is null or not private.hr_changes_can_open(p_change) then
    raise exception 'Not found.' using errcode = 'P0002';
  end if;
  select * into c from private.hr_changes where id = p_change for update;
  if c.id is null or not private.hr_changes_can_open(p_change) then     -- again: somebody may have been named while we waited
    raise exception 'Not found.' using errcode = 'P0002';
  end if;
  if p_write and c.state = 'closed' then
    raise exception 'This plan is closed. Open it again to change it.' using errcode = 'P0001';
  end if;
  return c;
end;
$$;

create function private.hr_changes_write_log(c private.hr_changes, p_action text, p_detail text default null)
returns void
language sql security definer set search_path = '' as $$
  insert into private.hr_changes_log (change_id, organisation_id, actor_id, actor_name, action, detail)
  values (c.id, c.organisation_id, (select auth.uid()), private.hr_case_name((select auth.uid())), p_action, left(p_detail, 300));
$$;

create function private.hr_changes_need_handler(c private.hr_changes)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.hr_changes_handlers h where h.change_id = c.id and h.removed_on is null
                 and h.user_id in (select private.hr_case_able(c.organisation_id, c.location_id))) then
    raise exception 'Choose somebody else first.' using errcode = 'P0001';
  end if;
end;
$$;

-- The fields of a plan, checked. Only what is sent is set.
create function private.hr_changes_fields(c private.hr_changes, p_payload jsonb, p_allowed text[])
returns private.hr_changes
language plpgsql stable security definer set search_path = '' as $$
declare k text; v text; n integer; v_day date;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or pg_column_size(p_payload) > 4000 then
    raise exception 'Please check the details and try again.' using errcode = 'P0001';
  end if;
  for k in select jsonb_object_keys(p_payload) loop
    if k <> all (p_allowed) then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
    v := nullif(btrim(coalesce(p_payload ->> k, '')), '');
    if k = 'kind' then
      if v is null or v not in ('redundancy', 'new_structure', 'transfer', 'hours_or_terms', 'moving', 'other') then
        raise exception 'Please check the details and try again.' using errcode = 'P0001';
      end if;
      c.kind := v;
    elsif k = 'title' then
      if char_length(v) not between 2 and 120 then raise exception 'Give it a name of 2 to 120 characters, or none.' using errcode = 'P0001'; end if;
      c.title := v;
    elsif k in ('people_here', 'people_whole') then
      if v !~ '^[0-9]{1,6}$' or v::integer > 100000 then raise exception 'Give the number of people as a whole number.' using errcode = 'P0001'; end if;
      n := v::integer;
      if k = 'people_here' then c.people_here := n; else c.people_whole := n; end if;
    elsif k in ('starts_on', 'first_on') then
      begin v_day := v::date; exception when others then raise exception 'Check the date.' using errcode = 'P0001'; end;
      if v_day not between date '2000-01-01' and date '2100-12-31' then raise exception 'Check the date.' using errcode = 'P0001'; end if;
      if k = 'starts_on' then c.starts_on := v_day; else c.first_on := v_day; end if;
    end if;
  end loop;
  if c.kind is null then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  if c.people_whole < c.people_here then
    raise exception 'The whole business can''t have fewer people than one workplace.' using errcode = 'P0001';
  end if;
  return c;
end;
$$;

-- ── The list and one plan ──
create function public.hr_changes(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not private.hr_can(p_org, 'hr.cases') then
    raise exception 'You cannot see this.' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'title', c.title, 'state', c.state, 'opened_on', c.opened_on, 'closed_on', c.closed_on,
            'location', (select l.name from public.locations l where l.id = c.location_id),
            'new', not exists (select 1 from private.hr_changes_log g where g.change_id = c.id and g.action in ('opened', 'created') and g.actor_id = (select auth.uid())),
            'next_on', (select min(s.on_date) from private.hr_changes_steps s where s.change_id = c.id and not s.done and c.state = 'open'))
            order by c.state desc, c.opened_on desc, c.id), '[]'::jsonb)
          from private.hr_changes c
          where c.organisation_id = p_org
            and c.id in (select h.change_id from private.hr_changes_handlers h where h.user_id = (select auth.uid()) and h.removed_on is null)
            and private.hr_changes_can_open(c.id));
end;
$$;

create function public.hr_changes_plan(p_change uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c private.hr_changes := private.hr_changes_get(p_change, false);
begin
  -- The page is drawn again after every change: that isn't a new opening when this person's last line is under a minute old.
  if not exists (select 1 from private.hr_changes_log g where g.change_id = c.id and g.actor_id = (select auth.uid()) and g.action <> 'created' and g.at > clock_timestamp() - interval '1 minute')
     or not exists (select 1 from private.hr_changes_log g where g.change_id = c.id and g.actor_id = (select auth.uid()) and g.action = 'opened') then
    perform private.hr_changes_write_log(c, 'opened');
  end if;
  return jsonb_build_object(
    'id', c.id, 'kind', c.kind, 'title', c.title, 'state', c.state, 'opened_on', c.opened_on, 'closed_on', c.closed_on, 'version', c.version,
    'location', (select l.name from public.locations l where l.id = c.location_id), 'today', private.org_today(c.organisation_id),
    'people_here', c.people_here, 'people_whole', c.people_whole, 'starts_on', c.starts_on, 'first_on', c.first_on,
    'held', exists (select 1 from private.hr_holds h where h.kind = 'changes' and h.record_id = c.id and h.released_at is null),
    'rules', (select jsonb_agg(jsonb_build_object('from', r.from_day, 'exact', r.exact, 'least', r.least, 'large', r.large, 'days', r.days, 'days_large', r.days_large,
                'whole_business', r.whole_business, 'whole_least', r.whole_least, 'source', r.source, 'checked_on', r.checked_on) order by r.from_day) from private.hr_changes_rules r),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'user_id', p.user_id, 'name', p.name) order by p.name, p.id), '[]')
               from private.hr_changes_people p where p.change_id = c.id),
    'handlers', (select coalesce(jsonb_agg(jsonb_build_object('user_id', h.user_id, 'name', h.name, 'me', h.user_id = (select auth.uid()),
                   'able', h.user_id in (select private.hr_case_able(c.organisation_id, c.location_id))) order by h.added_on, h.name), '[]')
                 from private.hr_changes_handlers h where h.change_id = c.id and h.removed_on is null),
    'can_add', (select coalesce(jsonb_agg(jsonb_build_object('user_id', u, 'name', private.hr_case_name(u)) order by private.hr_case_name(u), u), '[]')
                from private.hr_case_able(c.organisation_id, c.location_id) u
                where not exists (select 1 from private.hr_changes_handlers h where h.change_id = c.id and h.user_id = u and h.removed_on is null)
                  and not exists (select 1 from private.hr_changes_people p where p.change_id = c.id and p.user_id = u)),
    'steps', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'key', s.key, 'title', s.title, 'on', s.on_date, 'done', s.done) order by s.position, s.id), '[]')
              from private.hr_changes_steps s where s.change_id = c.id),
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'text', n.body, 'by', n.by_name, 'at', n.at) order by n.at desc, n.id), '[]')
              from private.hr_changes_notes n where n.change_id = c.id),
    'log', (select coalesce(jsonb_agg(jsonb_build_object('by', g.actor_name, 'what', g.action, 'detail', g.detail, 'at', g.at) order by g.at desc, g.id), '[]')
            from (select * from private.hr_changes_log g where g.change_id = c.id order by g.at desc, g.id limit 200) g));
end;
$$;

-- ── Writing ──
create function public.hr_changes_open(p_org uuid, p_payload jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare c private.hr_changes; v_loc uuid;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.cases') then
    raise exception 'You cannot start a plan.' using errcode = '42501';
  end if;
  c := private.hr_changes_fields(c, p_payload, '{kind,title,location_id}');
  if nullif(p_payload ->> 'location_id', '') is not null then
    select l.id into v_loc from public.locations l where l.id = private.try_uuid(p_payload ->> 'location_id') and l.organisation_id = p_org;
    if v_loc is null then raise exception 'Choose one of your own properties.' using errcode = 'P0001'; end if;
  end if;
  if (select auth.uid()) not in (select private.hr_case_able(p_org, v_loc)) then
    raise exception 'Choose one of your own properties.' using errcode = 'P0001';
  end if;
  insert into private.hr_changes (organisation_id, location_id, kind, title, opened_on)
  values (p_org, v_loc, c.kind, c.title, private.org_today(p_org)) returning * into c;
  insert into private.hr_changes_handlers (change_id, organisation_id, user_id, name, added_on)
  values (c.id, p_org, (select auth.uid()), private.hr_case_name((select auth.uid())), c.opened_on);
  insert into private.hr_changes_steps (change_id, organisation_id, position, key)
  select c.id, p_org, x.i, x.k
  from unnest(case when c.kind = 'redundancy' then '{reasons,solicitor,representatives,rps,meetings}'::text[] else '{reasons,solicitor,meetings}'::text[] end) with ordinality x(k, i);
  perform private.hr_changes_write_log(c, 'created');
  return c.id;
end;
$$;

create function public.hr_changes_save(p_change uuid, p_seen integer, p_payload jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare c private.hr_changes := private.hr_changes_get(p_change, true);
begin
  if p_seen is distinct from c.version then
    raise exception 'Somebody else changed this in the meantime. Load the page again.' using errcode = 'P0001';
  end if;
  c := private.hr_changes_fields(c, p_payload, '{kind,title,people_here,people_whole,starts_on,first_on}');
  update private.hr_changes x set kind = c.kind, title = c.title, people_here = c.people_here, people_whole = c.people_whole,
    starts_on = c.starts_on, first_on = c.first_on, version = x.version + 1
  where x.id = c.id;
  perform private.hr_changes_write_log(c, 'saved');
end;
$$;

create function public.hr_changes_state(p_change uuid, p_state text)
returns void
language plpgsql security definer set search_path = '' as $$
declare c private.hr_changes := private.hr_changes_get(p_change, false);
begin
  if p_state is null or p_state not in ('open', 'closed') then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  if p_state = c.state then return; end if;
  update private.hr_changes set state = p_state, closed_on = case when p_state = 'closed' then private.org_today(c.organisation_id) end where id = c.id;
  perform private.hr_changes_write_log(c, case when p_state = 'closed' then 'closed' else 'opened_again' end);
end;
$$;

create function public.hr_changes_save_step(p_change uuid, p_step uuid, p_payload jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare c private.hr_changes := private.hr_changes_get(p_change, true); s private.hr_changes_steps; k text;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  for k in select jsonb_object_keys(p_payload) loop
    if k not in ('title', 'on', 'done') then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  end loop;
  if p_step is null then
    if (select count(*) from private.hr_changes_steps where change_id = c.id) >= 40 then raise exception 'A plan can have up to 40 steps.' using errcode = 'P0001'; end if;
    s.id := gen_random_uuid(); s.change_id := c.id; s.organisation_id := c.organisation_id; s.done := false;
    s.position := coalesce((select max(x.position) from private.hr_changes_steps x where x.change_id = c.id), 0) + 1;
  else
    select * into s from private.hr_changes_steps x where x.id = p_step and x.change_id = c.id;
    if s.id is null then raise exception 'That step is no longer there.' using errcode = 'P0001'; end if;
  end if;
  if p_payload ? 'title' then s.title := nullif(btrim(coalesce(p_payload ->> 'title', '')), ''); end if;
  if s.title is null and s.key is null or char_length(s.title) not between 2 and 120 then
    raise exception 'Give the step a name (2 to 120 characters).' using errcode = 'P0001';
  end if;
  if p_payload ? 'on' then
    begin s.on_date := nullif(p_payload ->> 'on', '')::date; exception when others then raise exception 'Check the date.' using errcode = 'P0001'; end;
    if s.on_date not between date '2000-01-01' and date '2100-12-31' then raise exception 'Check the date.' using errcode = 'P0001'; end if;
  end if;
  if p_payload ? 'done' then
    if jsonb_typeof(p_payload -> 'done') <> 'boolean' then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
    s.done := (p_payload ->> 'done')::boolean;
  end if;
  insert into private.hr_changes_steps select s.* on conflict (id) do update set title = excluded.title, on_date = excluded.on_date, done = excluded.done;
  perform private.hr_changes_write_log(c, 'step_saved', coalesce(s.title, s.key));
  return s.id;
end;
$$;

create function public.hr_changes_remove_step(p_change uuid, p_step uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare c private.hr_changes := private.hr_changes_get(p_change, true); v text;
begin
  delete from private.hr_changes_steps where id = p_step and change_id = c.id returning coalesce(title, key) into v;
  if v is not null then perform private.hr_changes_write_log(c, 'step_removed', v); end if;
end;
$$;

-- Somebody affected: a colleague from the list, or a name. Whoever the name means exactly is shut out, also when they plan it now.
create function public.hr_changes_add_person(p_change uuid, p_payload jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare c private.hr_changes := private.hr_changes_get(p_change, true); v_ids uuid[]; v_name text; u uuid;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  if p_payload ->> 'user_id' is not null then
    select array_agg(m.user_id) into v_ids from public.memberships m where m.organisation_id = c.organisation_id and m.user_id = private.try_uuid(p_payload ->> 'user_id');
    if v_ids is null then raise exception 'Choose somebody from the list, or write a name.' using errcode = 'P0001'; end if;
  else
    v_name := regexp_replace(btrim(coalesce(p_payload ->> 'name', '')), '\s+', ' ', 'g');
    if char_length(v_name) not between 2 and 120 then raise exception 'Write a name (2 to 120 characters).' using errcode = 'P0001'; end if;
    select coalesce(array_agg(distinct x), '{}') into v_ids from private.hr_case_by_name(c.organisation_id, v_name) x;
  end if;
  if (select count(*) from private.hr_changes_people where change_id = c.id) + greatest(cardinality(v_ids), 1) > 500 then
    raise exception 'A plan can name up to 500 people.' using errcode = 'P0001';
  end if;
  if cardinality(v_ids) = 0 then
    if exists (select 1 from private.hr_changes_handlers h where h.change_id = c.id and h.removed_on is null and private.hr_name_can_mean(v_name, h.user_id)) then
      raise exception 'This name can mean somebody who can open this plan. Choose the right person from the list, or write the whole name.' using errcode = 'P0001';
    end if;
    if exists (select 1 from private.hr_changes_people p where p.change_id = c.id and p.user_id is null and lower(p.name) = lower(v_name)) then return; end if;
    insert into private.hr_changes_people (change_id, organisation_id, name) values (c.id, c.organisation_id, v_name);
  else
    foreach u in array v_ids loop
      insert into private.hr_changes_people (change_id, organisation_id, user_id, name) values (c.id, c.organisation_id, u, private.hr_case_name(u))
      on conflict (change_id, user_id) where user_id is not null do nothing;
    end loop;
    update private.hr_changes_handlers h set removed_on = private.org_today(c.organisation_id)
    where h.change_id = c.id and h.removed_on is null and h.user_id = any (v_ids);
    perform private.hr_changes_need_handler(c);
  end if;
  perform private.hr_changes_write_log(c, 'person_added', coalesce(v_name, private.hr_case_name(v_ids[1])));
end;
$$;

create function public.hr_changes_remove_person(p_change uuid, p_person uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare c private.hr_changes := private.hr_changes_get(p_change, true); v text;
begin
  delete from private.hr_changes_people where id = p_person and change_id = c.id returning name into v;
  if v is not null then perform private.hr_changes_write_log(c, 'person_removed', v); end if;
end;
$$;

create function public.hr_changes_add_handler(p_change uuid, p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare c private.hr_changes := private.hr_changes_get(p_change, true); v_today date := private.org_today(c.organisation_id);
begin
  if p_user is null or p_user not in (select private.hr_case_able(c.organisation_id, c.location_id))
     or exists (select 1 from private.hr_changes_people p where p.change_id = c.id and p.user_id = p_user) then
    raise exception 'Choose somebody from the list.' using errcode = 'P0001';
  end if;
  if exists (select 1 from private.hr_changes_handlers h where h.change_id = c.id and h.user_id = p_user and h.removed_on is null) then return; end if;
  if exists (select 1 from private.hr_changes_people p where p.change_id = c.id and p.user_id is null and private.hr_name_can_mean(p.name, p_user)) then
    raise exception 'A name in this plan can mean this person. If it is somebody else, take that name out and choose the right person from the list, or write the whole name.' using errcode = 'P0001';
  end if;
  insert into private.hr_changes_handlers (change_id, organisation_id, user_id, name, added_on)
  values (c.id, c.organisation_id, p_user, private.hr_case_name(p_user), v_today);
  perform private.hr_changes_write_log(c, 'handler_added', private.hr_case_name(p_user));
  perform private.notify(c.organisation_id, p_user, 'reading.new', 'Something new for you to read', null, '/staff/hr-plan/changes');
end;
$$;

create function public.hr_changes_remove_handler(p_change uuid, p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare c private.hr_changes := private.hr_changes_get(p_change, true); v text;
begin
  update private.hr_changes_handlers set removed_on = private.org_today(c.organisation_id)
  where change_id = c.id and user_id = p_user and removed_on is null returning name into v;
  if v is null then return; end if;
  perform private.hr_changes_need_handler(c);
  perform private.hr_changes_write_log(c, 'handler_removed', v);
end;
$$;

create function public.hr_changes_add_note(p_change uuid, p_text text)
returns void
language plpgsql security definer set search_path = '' as $$
declare c private.hr_changes := private.hr_changes_get(p_change, true);
begin
  if (select count(*) from private.hr_changes_notes where change_id = c.id) >= 1000 then raise exception 'This plan has 1,000 notes, the most it can hold.' using errcode = 'P0001'; end if;
  insert into private.hr_changes_notes (change_id, organisation_id, body, by_name)
  values (c.id, c.organisation_id, private.hr_case_clean_text(p_text, 8000), private.hr_case_name((select auth.uid())));
  perform private.hr_changes_write_log(c, 'note_added');
end;
$$;

create function public.hr_changes_hold(p_change uuid, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare c private.hr_changes := private.hr_changes_get(p_change, false); v text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v is null then
    delete from private.hr_holds h where h.kind = 'changes' and h.record_id = c.id;
    if found then perform private.hr_changes_write_log(c, 'hold_ended'); end if;
    return;
  end if;
  if char_length(v) not between 3 and 300 then raise exception 'Say in a few words why this is kept (3 to 300 characters).' using errcode = 'P0001'; end if;
  if not exists (select 1 from private.hr_holds h where h.kind = 'changes' and h.record_id = c.id and h.released_at is null) then
    -- no person and no reason here: this row only stops the nightly clean-up
    insert into private.hr_holds (organisation_id, kind, record_id, reason) values (c.organisation_id, 'changes', c.id, 'See the record');
  end if;
  perform private.hr_changes_write_log(c, 'hold_started', v);
end;
$$;

-- ── Leaving, and how long it is kept ──
create function private.tg_hr_changes_handler_left()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update private.hr_changes_handlers h set removed_on = (now() at time zone 'Europe/London')::date
  where h.organisation_id = old.organisation_id and h.user_id = old.user_id and h.removed_on is null;
  return null;
end;
$$;
create trigger memberships_hr_changes_left after update of deleted_at on public.memberships
  for each row when (new.deleted_at is not null and old.deleted_at is null) execute function private.tg_hr_changes_handler_left();
create trigger memberships_hr_changes_gone after delete on public.memberships
  for each row execute function private.tg_hr_changes_handler_left();

-- The rule for closed cases (20270117025080): a closed plan keeps the longest time that counted for it so far.
create function private.tg_hr_changes_keep()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update private.hr_changes c
  set keep_months = greatest(coalesce(c.keep_months, 0), private.hr_keep_months(new.organisation_id, 'changes'))
  where c.organisation_id = new.organisation_id and c.state = 'closed';
  return new;
end;
$$;
create trigger hr_retention_changes_keep before insert or update on private.hr_retention
  for each row when (new.kind = 'changes') execute function private.tg_hr_changes_keep();

create function private.tg_hr_changes_reopened()
returns trigger
language plpgsql set search_path = '' as $$
begin
  new.keep_months := null;
  return new;
end;
$$;
create trigger hr_changes_reopened before update of state on private.hr_changes
  for each row when (old.state = 'closed' and new.state <> 'closed') execute function private.tg_hr_changes_reopened();

create function private.hr_purge_changes(p_today date, p_limit integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  -- Everybody who could open it has left: closed today, so that its keeping time can end.
  update private.hr_changes c set state = 'closed', closed_on = p_today
  where c.state = 'open' and not exists (select 1 from private.hr_changes_handlers h where h.change_id = c.id and h.removed_on is null);
  with due as (
    select c.id from private.hr_changes c
    where c.state = 'closed' and c.closed_on + make_interval(months => greatest(private.hr_keep_months(c.organisation_id, 'changes'), coalesce(c.keep_months, 0))) < p_today
      and not private.hr_held(c.organisation_id, 'changes', c.id, null)
    order by c.closed_on, c.id limit greatest(coalesce(p_limit, 500), 1) for update of c skip locked
  ), gone as (delete from private.hr_changes c using due where c.id = due.id returning c.id)
  select count(*) into n from gone;
  return n;
end;
$$;
insert into private.hr_retention_kinds (kind, sort, name, default_months, min_months, max_months, law_line, closed, purge_fn)
values ('changes', (select max(sort) + 1 from private.hr_retention_kinds), 'Plans for changes', 72, 6, 120, null, true, 'hr_purge_changes');

revoke all on function private.hr_changes_can_open(uuid), private.hr_changes_get(uuid, boolean), private.hr_changes_write_log(private.hr_changes, text, text),
  private.hr_changes_need_handler(private.hr_changes), private.hr_changes_fields(private.hr_changes, jsonb, text[]), private.hr_purge_changes(date, integer),
  private.tg_hr_changes_handler_left(), private.tg_hr_changes_keep(), private.tg_hr_changes_reopened(),
  public.hr_changes(uuid), public.hr_changes_plan(uuid), public.hr_changes_open(uuid, jsonb), public.hr_changes_save(uuid, integer, jsonb), public.hr_changes_state(uuid, text),
  public.hr_changes_save_step(uuid, uuid, jsonb), public.hr_changes_remove_step(uuid, uuid), public.hr_changes_add_person(uuid, jsonb), public.hr_changes_remove_person(uuid, uuid),
  public.hr_changes_add_handler(uuid, uuid), public.hr_changes_remove_handler(uuid, uuid), public.hr_changes_add_note(uuid, text), public.hr_changes_hold(uuid, text)
  from public, anon, authenticated;
grant execute on function
  public.hr_changes(uuid), public.hr_changes_plan(uuid), public.hr_changes_open(uuid, jsonb), public.hr_changes_save(uuid, integer, jsonb), public.hr_changes_state(uuid, text),
  public.hr_changes_save_step(uuid, uuid, jsonb), public.hr_changes_remove_step(uuid, uuid), public.hr_changes_add_person(uuid, jsonb), public.hr_changes_remove_person(uuid, uuid),
  public.hr_changes_add_handler(uuid, uuid), public.hr_changes_remove_handler(uuid, uuid), public.hr_changes_add_note(uuid, text), public.hr_changes_hold(uuid, text)
  to authenticated;
