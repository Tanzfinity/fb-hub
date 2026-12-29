-- Taventra Hub · Cases: the closed store (plan "HR: the 7 pillars", task 5; owner's approval 29/12/2026).
--
-- The most private data in the product. The rules that must hold (plan, "Confidential reports and cases"):
--  * A person named in a case ("about"), or who raised it, can never open it, whatever their role. Every function asks
--    private.hr_can_open_case() first and answers everybody else exactly as for a case that doesn't exist ("Not found.").
--  * hr.cases alone opens nothing. Each case lists its handlers; only a handler adds one, and nobody adds themselves.
--  * Nothing is written outside these tables: no audit trigger, no hr_access_log, no counts, no event. Each case has its own
--    log, read inside the case only. A notice says "Something new for you to read" and links to the page, not to the case.
--  * People are kept by user id and name with NO foreign key: a delete elsewhere must never fail, or act differently, because
--    of a case (that would give it away), and a person deleted and invited back stays shut out (same user id).
--  * A business may switch the part off. Cases already there stay open to their handlers: otherwise a person named in one could
--    close it by a switch.
-- What can't be stopped: a second account of the same person under another name and e-mail address; a handler who tells somebody.
-- Test: supabase/tests/hr_cases_test.sql, hr_cases_silence_test.sql. Rollback: docs/rollback/2027-01-17-hr-speak.sql.

create table private.hr_cases (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid references public.locations (id) on delete set null,
  kind text not null check (kind in ('harassment', 'grievance', 'disciplinary', 'whistleblowing', 'other')),
  state text not null default 'open' check (state in ('open', 'closed')),
  origin text not null check (origin in ('handler', 'report')),
  nameless boolean not null default false,
  opened_on date not null,                    -- the day only, on purpose: never add a time here
  closed_on date,
  reader_id uuid,                             -- a report: the person it was sent to
  form_hash text unique check (form_hash ~ '^[0-9a-f]{64}$'),   -- one form makes one report
  code_hash text unique check (code_hash ~ '^[0-9a-f]{64}$'),   -- a report without a name
  tell_on date,                               -- handlers are told on this morning (a report or answer without a name)
  told_nobody_reads boolean not null default false,   -- the person who reported knows that nobody can read it any more
  check ((state = 'closed') = (closed_on is not null)),
  check (nameless = (code_hash is not null))
);
create index hr_cases_org_idx on private.hr_cases (organisation_id);
create index hr_cases_location_idx on private.hr_cases (location_id);
create index hr_cases_tell_idx on private.hr_cases (tell_on) where tell_on is not null;

create table private.hr_case_people (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references private.hr_cases (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  role text not null check (role in ('about', 'raised_by', 'witness')),
  user_id uuid,
  name text not null check (char_length(name) between 1 and 120)
);
create unique index hr_case_people_user_idx on private.hr_case_people (case_id, user_id) where user_id is not null;
create index hr_case_people_case_idx on private.hr_case_people (case_id);
create index hr_case_people_org_idx on private.hr_case_people (organisation_id);
create index hr_case_people_who_idx on private.hr_case_people (user_id);

create table private.hr_case_handlers (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references private.hr_cases (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null,
  name text not null,
  does text not null check (does in ('handles', 'looks_into', 'meeting', 'appeal', 'helps')),
  added_on date not null,
  shown_from date not null,                   -- chosen by somebody without a name: from the next day, so nobody can tell the time
  removed_on date
);
create unique index hr_case_handlers_now_idx on private.hr_case_handlers (case_id, user_id) where removed_on is null;
create index hr_case_handlers_case_idx on private.hr_case_handlers (case_id);
create index hr_case_handlers_org_idx on private.hr_case_handlers (organisation_id);
create index hr_case_handlers_user_idx on private.hr_case_handlers (user_id) where removed_on is null;

create table private.hr_case_steps (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references private.hr_cases (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  position integer not null,
  key text check (key in ('received', 'answered', 'looked_into', 'meeting', 'decision', 'appeal')),
  title text check (char_length(title) between 2 and 120),       -- empty: the page's own words for the key
  on_date date,
  by_user uuid,
  by_name text,
  done boolean not null default false,
  same_person boolean not null default false,                    -- the meeting or appeal is held by somebody who was already involved
  check (key is not null or title is not null)
);
create index hr_case_steps_case_idx on private.hr_case_steps (case_id, position);
create index hr_case_steps_org_idx on private.hr_case_steps (organisation_id);
create index hr_case_steps_date_idx on private.hr_case_steps (on_date) where not done;

create table private.hr_case_notes (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references private.hr_cases (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  body text not null check (char_length(body) between 2 and 8000),
  by_user uuid not null,
  by_name text not null,
  at timestamptz not null default clock_timestamp()
);
create index hr_case_notes_case_idx on private.hr_case_notes (case_id, at);
create index hr_case_notes_org_idx on private.hr_case_notes (organisation_id);

create table private.hr_case_messages (
  id bigint generated always as identity primary key,
  case_id uuid not null references private.hr_cases (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  from_reporter boolean not null,
  by_user uuid,                               -- a handler; never the person who reported
  by_name text,
  body text not null check (char_length(body) between 2 and 8000),
  on_day date not null,                       -- the day only
  shown_from date not null,                   -- without a name: handlers see it from the next day
  check (from_reporter = (by_user is null))
);
create index hr_case_messages_case_idx on private.hr_case_messages (case_id, id);
create index hr_case_messages_org_idx on private.hr_case_messages (organisation_id);

create table private.hr_case_log (
  id bigint generated always as identity primary key,
  case_id uuid not null references private.hr_cases (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  actor_id uuid,                              -- empty: the person who reported
  actor_name text,
  action text not null check (action in ('opened', 'case_added', 'report_received', 'note_added', 'step_saved', 'step_removed', 'person_added',
    'person_removed', 'handler_added', 'handler_removed', 'message_sent', 'message_received', 'reader_chosen', 'kind_changed', 'closed', 'opened_again',
    'hold_started', 'hold_ended', 'file_added', 'file_opened', 'file_removed')),
  detail text,
  file_id uuid,                               -- file_opened: reading it from Storage is allowed for 2 minutes after this line
  on_day date not null,
  at timestamptz,                             -- empty for anything the person who reported did
  check ((actor_id is null) = (at is null))
);
create index hr_case_log_case_idx on private.hr_case_log (case_id, id);
create index hr_case_log_org_idx on private.hr_case_log (organisation_id);

do $$
declare t text;
begin
  foreach t in array '{hr_cases,hr_case_people,hr_case_handlers,hr_case_steps,hr_case_notes,hr_case_messages,hr_case_log}'::text[] loop
    execute format('alter table private.%I enable row level security', t);
    execute format('revoke all on private.%I from public, anon, authenticated, service_role', t);
  end loop;
end;
$$;
comment on table private.hr_cases is 'Confidential cases. Reached only through hr_case_* functions, each of which asks private.hr_can_open_case() first. Never read this from a count, report, search, export or the Manager Assistant.';

-- Who could handle a case at this property: may handle cases, still here, and reaches the property. No property known: only
-- somebody who reaches all of them.
create function private.hr_case_able(p_org uuid, p_location uuid)
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select u from private.members_with_permission(p_org, 'hr.cases', p_location) u
  where private.person_module_ok(p_org, u, 'hr_pay')
    and (p_location is not null or u in (select private.members_with_permission(p_org, 'locations.access_all')));
$$;

create function private.hr_can_open_case(p_case uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.hr_cases c
    join private.hr_case_handlers h on h.case_id = c.id and h.user_id = (select auth.uid()) and h.removed_on is null
      and h.shown_from <= private.org_today(c.organisation_id)
    where c.id = p_case
      and not exists (select 1 from private.hr_case_people p where p.case_id = c.id and p.user_id = (select auth.uid()) and p.role in ('about', 'raised_by'))
      and private.hr_can(c.organisation_id, 'hr.cases')
      and (select auth.uid()) in (select private.hr_case_able(c.organisation_id, c.location_id)));
$$;

-- The gate of every case function: the case, locked, or the same "Not found." for everybody who may not open it.
create function private.hr_case_get(p_case uuid, p_change boolean)
returns private.hr_cases
language plpgsql security definer set search_path = '' as $$
declare c private.hr_cases;
begin
  if p_case is null or not private.hr_can_open_case(p_case) then
    raise exception 'Not found.' using errcode = 'P0002';
  end if;
  select * into c from private.hr_cases where id = p_case for update;
  if c.id is null or not private.hr_can_open_case(p_case) then     -- again: somebody may have been named while we waited
    raise exception 'Not found.' using errcode = 'P0002';
  end if;
  if p_change and c.state = 'closed' then
    raise exception 'This case is closed. Open it again to change it.' using errcode = 'P0001';
  end if;
  return c;
end;
$$;

create function private.hr_case_name(p_user uuid)
returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select nullif(left(private.person_name(p.preferred_name, p.full_name), 120), '') from public.profiles p where p.id = p_user), 'Somebody without a name');
$$;

create function private.hr_case_write_log(p_case uuid, p_org uuid, p_action text, p_detail text default null, p_file uuid default null)
returns void
language sql security definer set search_path = '' as $$
  insert into private.hr_case_log (case_id, organisation_id, actor_id, actor_name, action, detail, file_id, on_day, at)
  values (p_case, p_org, (select auth.uid()), private.hr_case_name((select auth.uid())), p_action, left(p_detail, 300), p_file, private.org_today(p_org), clock_timestamp());
$$;

-- Tells the handlers (not the one acting). The same words whatever happened.
-- 'reading' belongs to no module, so that it also reaches somebody whose department has no HR & Pay.
create function private.hr_case_tell(p_case uuid)
returns void
language sql security definer set search_path = '' as $$
  select private.notify(c.organisation_id, h.user_id, 'reading.new', 'Something new for you to read', null, '/staff/cases')
  from private.hr_cases c join private.hr_case_handlers h on h.case_id = c.id and h.removed_on is null
  where c.id = p_case and h.user_id in (select private.hr_case_able(c.organisation_id, c.location_id));
$$;

-- Somebody of this business by the name that was typed. Two people with that name: both. Used to shut out, never to let in.
create function private.hr_case_by_name(p_org uuid, p_name text)
returns setof uuid
language sql stable security definer set search_path = '' as $$
  with w as (select lower(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g')) as n)
  select m.user_id from public.memberships m join public.profiles p on p.id = m.user_id, w
  where m.organisation_id = p_org and w.n <> ''
    and w.n in (lower(regexp_replace(btrim(coalesce(p.full_name, '')), '\s+', ' ', 'g')),
                lower(regexp_replace(btrim(coalesce(p.preferred_name, '')), '\s+', ' ', 'g')));
$$;

-- Adds one person. Somebody named or who raised it stops being a handler in the same step; refused only when nobody would be left.
create function private.hr_case_put_person(c private.hr_cases, p_role text, p_person jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_name text;
  v_ids uuid[];
  u uuid;
begin
  if p_person is null or jsonb_typeof(p_person) <> 'object' or p_role is null or p_role not in ('about', 'raised_by', 'witness') then
    raise exception 'Please check the details and try again.' using errcode = 'P0001';
  end if;
  if p_person ->> 'user_id' is not null then
    v_user := private.try_uuid(p_person ->> 'user_id');
    if not exists (select 1 from public.memberships m where m.organisation_id = c.organisation_id and m.user_id = v_user) then
      raise exception 'Choose somebody from the list, or write a name.' using errcode = 'P0001';
    end if;
    v_ids := array[v_user];
  else
    v_name := regexp_replace(btrim(coalesce(p_person ->> 'name', '')), '\s+', ' ', 'g');
    if char_length(v_name) not between 2 and 120 then
      raise exception 'Write a name (2 to 120 characters).' using errcode = 'P0001';
    end if;
    select coalesce(array_agg(distinct x), '{}') into v_ids from private.hr_case_by_name(c.organisation_id, v_name) x;
    -- a witness typed by a name that two people have stays a name
    if p_role = 'witness' and cardinality(v_ids) > 1 then v_ids := '{}'; end if;
  end if;
  if (select count(*) from private.hr_case_people where case_id = c.id) + greatest(cardinality(v_ids), 1) > 40 then
    raise exception 'A case can name up to 40 people.' using errcode = 'P0001';
  end if;
  if cardinality(v_ids) = 0 then
    if not exists (select 1 from private.hr_case_people p where p.case_id = c.id and p.user_id is null and lower(p.name) = lower(v_name) and p.role = p_role) then
      insert into private.hr_case_people (case_id, organisation_id, role, name) values (c.id, c.organisation_id, p_role, v_name);
    end if;
    return;
  end if;
  foreach u in array v_ids loop
    if exists (select 1 from private.hr_case_people p where p.case_id = c.id and p.user_id = u and p.role = 'raised_by') and p_role <> 'raised_by' then
      raise exception 'This person raised it. Open a separate case for something about them.' using errcode = 'P0001';
    end if;
    if p_role = 'raised_by' and exists (select 1 from private.hr_case_people p where p.case_id = c.id and p.user_id = u and p.role = 'about') then
      raise exception 'This case is about that person. Open a separate case for what they raise.' using errcode = 'P0001';
    end if;
    insert into private.hr_case_people (case_id, organisation_id, role, user_id, name)
    values (c.id, c.organisation_id, p_role, u, private.hr_case_name(u))
    on conflict (case_id, user_id) where user_id is not null do update
      set role = case when private.hr_case_people.role = 'about' then 'about' else excluded.role end;     -- never from "about" to less
  end loop;
  if p_role in ('about', 'raised_by') then
    update private.hr_case_handlers h set removed_on = private.org_today(c.organisation_id)
    where h.case_id = c.id and h.removed_on is null and h.user_id = any (v_ids);
  end if;
end;
$$;

create function private.hr_case_need_handler(c private.hr_cases)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.hr_case_handlers h where h.case_id = c.id and h.removed_on is null
                 and h.user_id in (select private.hr_case_able(c.organisation_id, c.location_id))) then
    raise exception 'Choose somebody else first.' using errcode = 'P0001';
  end if;
end;
$$;

-- The order of the Acas code: facts, letter, meeting with a companion, decision in writing, appeal. Each case can change it.
create function private.hr_case_first_steps(c private.hr_cases)
returns void
language sql security definer set search_path = '' as $$
  insert into private.hr_case_steps (case_id, organisation_id, position, key, on_date, done)
  select c.id, c.organisation_id, i::integer, k, case when k = 'received' then c.opened_on end, k = 'received'
  from unnest(case when c.kind = 'disciplinary' then '{received,looked_into,meeting,decision,appeal}'::text[]
                   else '{received,answered,looked_into,meeting,decision,appeal}'::text[] end) with ordinality s(k, i);
$$;

create function private.hr_case_clean_text(p_text text, p_most integer)
returns text
language plpgsql immutable set search_path = '' as $$
declare v text := btrim(coalesce(p_text, ''), E' \t\n\r');
begin
  if char_length(v) not between 2 and p_most then
    raise exception 'Write something first (up to % characters).', to_char(p_most, 'FM999,999') using errcode = 'P0001';
  end if;
  return v;
end;
$$;

-- For the pages ------------------------------------------------------------------------------------------------------
-- A handler opens a case themselves (told in person, a letter, a disciplinary matter). They handle it.
create function public.hr_case_open(p_org uuid, p_payload jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  c private.hr_cases;
  x jsonb;
  v_loc uuid;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.cases') then
    raise exception 'You cannot open a case.' using errcode = '42501';
  end if;
  if not private.hr_part_on(p_org, 'cases') then
    raise exception 'Cases are not set up yet. See HR set-up.' using errcode = 'P0001';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or pg_column_size(p_payload) > 20000
     or p_payload ->> 'kind' is null or p_payload ->> 'kind' not in ('harassment', 'grievance', 'disciplinary', 'whistleblowing', 'other')
     or jsonb_typeof(coalesce(p_payload -> 'about', '[]')) <> 'array' or jsonb_array_length(coalesce(p_payload -> 'about', '[]')) > 20 then
    raise exception 'Please check the details and try again.' using errcode = 'P0001';
  end if;
  if nullif(p_payload ->> 'location_id', '') is not null then
    select l.id into v_loc from public.locations l where l.id = private.try_uuid(p_payload ->> 'location_id') and l.organisation_id = p_org;
    if v_loc is null then raise exception 'Choose the property.' using errcode = 'P0001'; end if;
  end if;
  if (select auth.uid()) not in (select private.hr_case_able(p_org, v_loc)) then
    raise exception 'Choose one of your own properties.' using errcode = 'P0001';
  end if;
  insert into private.hr_cases (organisation_id, location_id, kind, origin, opened_on)
  values (p_org, v_loc, p_payload ->> 'kind', 'handler', private.org_today(p_org)) returning * into c;
  insert into private.hr_case_handlers (case_id, organisation_id, user_id, name, does, added_on, shown_from)
  values (c.id, p_org, (select auth.uid()), private.hr_case_name((select auth.uid())), 'handles', c.opened_on, c.opened_on);
  for x in select * from jsonb_array_elements(coalesce(p_payload -> 'about', '[]')) loop
    perform private.hr_case_put_person(c, 'about', x);
  end loop;
  if jsonb_typeof(coalesce(p_payload -> 'raised_by', 'null')) <> 'null' then
    perform private.hr_case_put_person(c, 'raised_by', p_payload -> 'raised_by');
  end if;
  perform private.hr_case_need_handler(c);
  perform private.hr_case_first_steps(c);
  perform private.hr_case_write_log(c.id, p_org, 'case_added');
  return c.id;
end;
$$;

-- The cases this person may open. Everybody with hr.cases gets the same answer when there is none for them.
create function public.hr_cases_list(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not private.hr_can(p_org, 'hr.cases') then
    raise exception 'You cannot see this.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'on', private.hr_part_on(p_org, 'cases'),
    'speak_up_on', private.hr_part_on(p_org, 'speak_up'),
    'cases', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'state', c.state, 'opened_on', c.opened_on, 'closed_on', c.closed_on,
                'location_id', c.location_id, 'origin', c.origin, 'nameless', c.nameless,
                'new', not exists (select 1 from private.hr_case_log g where g.case_id = c.id and g.action = 'opened' and g.actor_id = (select auth.uid()))
                       or exists (select 1 from private.hr_case_messages g where g.case_id = c.id and g.from_reporter and g.shown_from <= private.org_today(c.organisation_id)
                                  and g.shown_from > (select max(o.on_day) from private.hr_case_log o where o.case_id = c.id and o.action = 'opened' and o.actor_id = (select auth.uid()))),
                'next_on', (select min(s.on_date) from private.hr_case_steps s where s.case_id = c.id and not s.done and c.state = 'open'))
                order by c.state desc, c.opened_on desc, c.id), '[]'::jsonb)
              from private.hr_cases c
              where c.organisation_id = p_org
                and c.id in (select h.case_id from private.hr_case_handlers h where h.user_id = (select auth.uid()) and h.removed_on is null)
                and private.hr_can_open_case(c.id)));
end;
$$;

-- The whole case. Every call is an opening and is written in the case's log.
create function public.hr_case(p_case uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c private.hr_cases := private.hr_case_get(p_case, false);
  v_today date := private.org_today(c.organisation_id);
  v_out jsonb;
begin
  -- The page is drawn again after every change: that isn't a new opening when this person's last line is under a minute old.
  if not exists (select 1 from private.hr_case_log g where g.case_id = c.id and g.actor_id = (select auth.uid()) and g.at > clock_timestamp() - interval '1 minute')
     or not exists (select 1 from private.hr_case_log g where g.case_id = c.id and g.actor_id = (select auth.uid()) and g.action = 'opened') then
    perform private.hr_case_write_log(c.id, c.organisation_id, 'opened');
  end if;
  select jsonb_build_object(
    'id', c.id, 'kind', c.kind, 'state', c.state, 'origin', c.origin, 'nameless', c.nameless, 'opened_on', c.opened_on, 'closed_on', c.closed_on,
    'location_id', c.location_id, 'location', (select l.name from public.locations l where l.id = c.location_id),
    'held', exists (select 1 from private.hr_holds h where h.kind = 'cases' and h.record_id = c.id and h.released_at is null),
    'about', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'here', p.user_id is not null) order by p.name, p.id), '[]') from private.hr_case_people p where p.case_id = c.id and p.role = 'about'),
    'raised_by', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name, p.id), '[]') from private.hr_case_people p where p.case_id = c.id and p.role = 'raised_by'),
    'witnesses', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name, p.id), '[]') from private.hr_case_people p where p.case_id = c.id and p.role = 'witness'),
    'handlers', (select coalesce(jsonb_agg(jsonb_build_object('user_id', h.user_id, 'name', h.name, 'does', h.does, 'me', h.user_id = (select auth.uid()),
                   'able', h.user_id in (select private.hr_case_able(c.organisation_id, c.location_id))) order by h.added_on, h.name), '[]')
                 from private.hr_case_handlers h where h.case_id = c.id and h.removed_on is null),
    'can_add', (select coalesce(jsonb_agg(jsonb_build_object('user_id', u, 'name', private.hr_case_name(u)) order by private.hr_case_name(u), u), '[]')
                from private.hr_case_able(c.organisation_id, c.location_id) u
                where not exists (select 1 from private.hr_case_handlers h where h.case_id = c.id and h.user_id = u and h.removed_on is null)
                  and not exists (select 1 from private.hr_case_people p where p.case_id = c.id and p.user_id = u and p.role in ('about', 'raised_by'))),
    'steps', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'key', s.key, 'title', s.title, 'on', s.on_date, 'by', s.by_user, 'by_name', s.by_name,
                'done', s.done, 'same_person', s.same_person, 'suggested', case when s.by_user is null then private.hr_case_suggest(s) end)
                order by s.position, s.id), '[]') from private.hr_case_steps s where s.case_id = c.id),
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'text', n.body, 'by', n.by_name, 'at', n.at) order by n.at desc, n.id), '[]') from private.hr_case_notes n where n.case_id = c.id),
    'files', private.hr_case_files_of(c.id),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('mine', not g.from_reporter, 'by', g.by_name, 'text', g.body, 'on', g.on_day) order by g.id), '[]')
                 from private.hr_case_messages g where g.case_id = c.id and g.shown_from <= v_today),
    'can_message', c.origin = 'report',
    -- By day, and what the person who reported did at the end of its day: its place between two times would give the time away.
    'log', (select coalesce(jsonb_agg(jsonb_build_object('by', g.actor_name, 'what', g.action, 'detail', g.detail, 'on', g.on_day, 'at', g.at) order by g.on_day desc, g.at desc nulls last, g.id desc), '[]')
            from (select * from private.hr_case_log g where g.case_id = c.id and (g.at is not null or not c.nameless or g.on_day < v_today)
                  order by g.on_day desc, g.at desc nulls last, g.id desc limit 200) g))
  into v_out;
  return v_out;
end;
$$;

-- Somebody for the meeting who didn't look into it, and somebody for the appeal who did neither ("where practicable", Acas code).
create function private.hr_case_involved(p_step private.hr_case_steps, p_user uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.hr_case_steps s where s.case_id = p_step.case_id and s.by_user = p_user and s.id <> p_step.id
                 and s.key = any (case p_step.key when 'meeting' then '{looked_into}'::text[] when 'appeal' then '{looked_into,meeting,decision}'::text[] else '{}'::text[] end));
$$;
create function private.hr_case_suggest(p_step private.hr_case_steps)
returns uuid
language sql stable security definer set search_path = '' as $$
  select h.user_id from private.hr_case_handlers h join private.hr_cases c on c.id = h.case_id
  where p_step.key in ('meeting', 'appeal') and h.case_id = p_step.case_id and h.removed_on is null
    and h.user_id in (select private.hr_case_able(c.organisation_id, c.location_id))
    and not private.hr_case_involved(p_step, h.user_id)
    -- before anybody has looked into it there is nothing to keep apart
    and exists (select 1 from private.hr_case_steps s where s.case_id = p_step.case_id and s.key in ('looked_into', 'meeting', 'decision') and s.by_user is not null)
  order by (h.does = p_step.key) desc, h.added_on, h.name limit 1;
$$;

-- Replaced with the files (next migration).
create function private.hr_case_files_of(p_case uuid) returns jsonb
language sql stable security definer set search_path = '' as $$ select '[]'::jsonb; $$;

create function public.hr_case_add_note(p_case uuid, p_text text)
returns void
language plpgsql security definer set search_path = '' as $$
declare c private.hr_cases := private.hr_case_get(p_case, true);
begin
  if (select count(*) from private.hr_case_notes where case_id = c.id) >= 1000 then raise exception 'This case has 1,000 notes, the most it can hold.' using errcode = 'P0001'; end if;
  insert into private.hr_case_notes (case_id, organisation_id, body, by_user, by_name)
  values (c.id, c.organisation_id, private.hr_case_clean_text(p_text, 8000), (select auth.uid()), private.hr_case_name((select auth.uid())));
  perform private.hr_case_write_log(c.id, c.organisation_id, 'note_added');
end;
$$;

-- p_step empty: a new step at the end. Only what is sent changes: title, on, by, done, position.
create function public.hr_case_save_step(p_case uuid, p_step uuid, p_payload jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  c private.hr_cases := private.hr_case_get(p_case, true);
  s private.hr_case_steps;
  k text;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  for k in select jsonb_object_keys(p_payload) loop
    if k not in ('title', 'on', 'by', 'done', 'position') then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  end loop;
  if p_step is null then
    if (select count(*) from private.hr_case_steps where case_id = c.id) >= 40 then raise exception 'A case can have up to 40 steps.' using errcode = 'P0001'; end if;
    s.id := gen_random_uuid(); s.case_id := c.id; s.organisation_id := c.organisation_id; s.done := false; s.same_person := false;
    s.position := coalesce((select max(x.position) from private.hr_case_steps x where x.case_id = c.id), 0) + 1;
  else
    select * into s from private.hr_case_steps x where x.id = p_step and x.case_id = c.id;
    if s.id is null then raise exception 'That step is no longer there.' using errcode = 'P0001'; end if;
  end if;
  if p_payload ? 'title' then
    s.title := nullif(btrim(coalesce(p_payload ->> 'title', '')), '');
    if s.title is not null and char_length(s.title) not between 2 and 120 or s.title is null and s.key is null then
      raise exception 'Give the step a name (2 to 120 characters).' using errcode = 'P0001';
    end if;
  elsif s.key is null and s.title is null then
    raise exception 'Give the step a name (2 to 120 characters).' using errcode = 'P0001';
  end if;
  if p_payload ? 'on' then
    begin s.on_date := nullif(p_payload ->> 'on', '')::date; exception when others then raise exception 'Check the date.' using errcode = 'P0001'; end;
    if s.on_date not between date '2000-01-01' and date '2100-12-31' then raise exception 'Check the date.' using errcode = 'P0001'; end if;
  end if;
  if p_payload ? 'by' then
    if nullif(p_payload ->> 'by', '') is null then
      s.by_user := null; s.by_name := null;
    else
      select h.user_id, h.name into s.by_user, s.by_name from private.hr_case_handlers h
      where h.case_id = c.id and h.removed_on is null and h.user_id = private.try_uuid(p_payload ->> 'by');
      if s.by_user is null then raise exception 'Add this person to the case first.' using errcode = 'P0001'; end if;
    end if;
    s.same_person := s.by_user is not null and private.hr_case_involved(s, s.by_user);
  end if;
  if p_payload ? 'done' then
    if jsonb_typeof(p_payload -> 'done') <> 'boolean' then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
    s.done := (p_payload ->> 'done')::boolean;
  end if;
  if p_payload ? 'position' then
    if p_payload ->> 'position' !~ '^[0-9]{1,3}$' then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
    s.position := (p_payload ->> 'position')::integer;
  end if;
  insert into private.hr_case_steps select s.* on conflict (id) do update set
    title = excluded.title, on_date = excluded.on_date, by_user = excluded.by_user, by_name = excluded.by_name, done = excluded.done,
    position = excluded.position, same_person = excluded.same_person;
  perform private.hr_case_write_log(c.id, c.organisation_id, 'step_saved', coalesce(s.title, s.key));
  return s.id;
end;
$$;

create function public.hr_case_remove_step(p_case uuid, p_step uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare c private.hr_cases := private.hr_case_get(p_case, true); v text;
begin
  delete from private.hr_case_steps where id = p_step and case_id = c.id returning coalesce(title, key) into v;
  if v is not null then perform private.hr_case_write_log(c.id, c.organisation_id, 'step_removed', v); end if;
end;
$$;

create function public.hr_case_add_person(p_case uuid, p_payload jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare c private.hr_cases := private.hr_case_get(p_case, true);
begin
  perform private.hr_case_put_person(c, p_payload ->> 'role', p_payload - 'role');
  perform private.hr_case_need_handler(c);
  perform private.hr_case_write_log(c.id, c.organisation_id, 'person_added',
    case when p_payload ->> 'user_id' is not null then private.hr_case_name(private.try_uuid(p_payload ->> 'user_id')) else btrim(p_payload ->> 'name') end);
end;
$$;

create function public.hr_case_remove_person(p_case uuid, p_person uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare c private.hr_cases := private.hr_case_get(p_case, true); v private.hr_case_people;
begin
  select * into v from private.hr_case_people where id = p_person and case_id = c.id;
  if v.id is null then return; end if;
  if v.role = 'raised_by' and c.origin = 'report' then raise exception 'The person who sent the report stays on it.' using errcode = 'P0001'; end if;
  delete from private.hr_case_people where id = v.id;
  perform private.hr_case_write_log(c.id, c.organisation_id, 'person_removed', v.name);
end;
$$;

create function public.hr_case_add_handler(p_case uuid, p_user uuid, p_does text)
returns void
language plpgsql security definer set search_path = '' as $$
declare c private.hr_cases := private.hr_case_get(p_case, true);
begin
  if p_does is null or p_does not in ('handles', 'looks_into', 'meeting', 'appeal', 'helps') then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  if p_user is null or p_user not in (select private.hr_case_able(c.organisation_id, c.location_id))
     or exists (select 1 from private.hr_case_people p where p.case_id = c.id and p.user_id = p_user and p.role in ('about', 'raised_by')) then
    raise exception 'Choose somebody from the list.' using errcode = 'P0001';
  end if;
  if exists (select 1 from private.hr_case_handlers h where h.case_id = c.id and h.user_id = p_user and h.removed_on is null) then
    update private.hr_case_handlers set does = p_does where case_id = c.id and user_id = p_user and removed_on is null;
    return;
  end if;
  insert into private.hr_case_handlers (case_id, organisation_id, user_id, name, does, added_on, shown_from)
  values (c.id, c.organisation_id, p_user, private.hr_case_name(p_user), p_does, private.org_today(c.organisation_id), private.org_today(c.organisation_id));
  perform private.hr_case_write_log(c.id, c.organisation_id, 'handler_added', private.hr_case_name(p_user));
  perform private.notify(c.organisation_id, p_user, 'reading.new', 'Something new for you to read', null, '/staff/cases');
end;
$$;

create function public.hr_case_remove_handler(p_case uuid, p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare c private.hr_cases := private.hr_case_get(p_case, true); v text;
begin
  update private.hr_case_handlers set removed_on = private.org_today(c.organisation_id)
  where case_id = c.id and user_id = p_user and removed_on is null returning name into v;
  if v is null then return; end if;
  perform private.hr_case_need_handler(c);
  perform private.hr_case_write_log(c.id, c.organisation_id, 'handler_removed', v);
end;
$$;

create function public.hr_case_message(p_case uuid, p_text text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  c private.hr_cases := private.hr_case_get(p_case, true);
  v_day date := private.org_today(c.organisation_id);
begin
  if c.origin <> 'report' then raise exception 'There is nobody to send this to in the app. Speak to them, or give them a letter.' using errcode = 'P0001'; end if;
  if (select count(*) from private.hr_case_messages where case_id = c.id) >= 500 then raise exception 'This case has 500 messages, the most it can hold.' using errcode = 'P0001'; end if;
  insert into private.hr_case_messages (case_id, organisation_id, from_reporter, by_user, by_name, body, on_day, shown_from)
  values (c.id, c.organisation_id, false, (select auth.uid()), private.hr_case_name((select auth.uid())), private.hr_case_clean_text(p_text, 8000), v_day, v_day);
  perform private.hr_case_write_log(c.id, c.organisation_id, 'message_sent');
  perform private.notify(c.organisation_id, p.user_id, 'reading.new', 'Something new for you to read', null, '/me/speak-up')
  from private.hr_case_people p where p.case_id = c.id and p.role = 'raised_by' and p.user_id is not null;
end;
$$;

-- {kind} or {state}. A closed case can only be opened again.
create function public.hr_case_update(p_case uuid, p_payload jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare c private.hr_cases := private.hr_case_get(p_case, false);
begin
  if p_payload ->> 'state' = 'open' and c.state = 'closed' then
    update private.hr_cases set state = 'open', closed_on = null where id = c.id;
    perform private.hr_case_write_log(c.id, c.organisation_id, 'opened_again');
    return;
  end if;
  if c.state = 'closed' then raise exception 'This case is closed. Open it again to change it.' using errcode = 'P0001'; end if;
  if p_payload ->> 'state' = 'closed' then
    update private.hr_cases set state = 'closed', closed_on = private.org_today(c.organisation_id) where id = c.id;
    perform private.hr_case_write_log(c.id, c.organisation_id, 'closed');
  elsif p_payload ->> 'kind' in ('harassment', 'grievance', 'disciplinary', 'whistleblowing', 'other') then
    update private.hr_cases set kind = p_payload ->> 'kind' where id = c.id;
    perform private.hr_case_write_log(c.id, c.organisation_id, 'kind_changed', p_payload ->> 'kind');
  else
    raise exception 'Please check the details and try again.' using errcode = 'P0001';
  end if;
end;
$$;

-- Keep this case for a claim, with a reason (kept in the case only); empty ends it. Works on a closed case.
create function public.hr_case_hold(p_case uuid, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare c private.hr_cases := private.hr_case_get(p_case, false);
begin
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    delete from private.hr_holds h where h.kind = 'cases' and h.record_id = c.id;
    if found then perform private.hr_case_write_log(c.id, c.organisation_id, 'hold_ended'); end if;
    return;
  end if;
  if char_length(btrim(p_reason)) not between 3 and 300 then raise exception 'Say in a few words why this is kept (3 to 300 characters).' using errcode = 'P0001'; end if;
  if not exists (select 1 from private.hr_holds h where h.kind = 'cases' and h.record_id = c.id and h.released_at is null) then
    -- no person and no reason here: this row only stops the nightly clean-up
    insert into private.hr_holds (organisation_id, kind, record_id, reason) values (c.organisation_id, 'cases', c.id, 'See the record');
  end if;
  perform private.hr_case_write_log(c.id, c.organisation_id, 'hold_started', btrim(p_reason));
end;
$$;

-- A handler who leaves is off every case for good, also when invited back. Silent: it never fails and tells nobody.
create function private.tg_hr_case_handler_left()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update private.hr_case_handlers h set removed_on = (now() at time zone 'Europe/London')::date
  where h.organisation_id = old.organisation_id and h.user_id = old.user_id and h.removed_on is null;
  return null;
end;
$$;
create trigger memberships_hr_handler_left after update of deleted_at on public.memberships
  for each row when (new.deleted_at is not null and old.deleted_at is null) execute function private.tg_hr_case_handler_left();
create trigger memberships_hr_handler_gone after delete on public.memberships
  for each row execute function private.tg_hr_case_handler_left();

-- Closed cases go when their time is over, with everything in them. A hold keeps them.
create function private.hr_purge_cases(p_today date, p_limit integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  with due as (
    select c.id from private.hr_cases c
    where c.state = 'closed' and c.closed_on + make_interval(months => private.hr_keep_months(c.organisation_id, 'cases')) < p_today
      and not private.hr_held(c.organisation_id, 'cases', c.id, null)
    order by c.closed_on, c.id limit greatest(coalesce(p_limit, 500), 1) for update of c skip locked
  ), gone as (delete from private.hr_cases c using due where c.id = due.id returning c.id)
  select count(*) into n from gone;
  return n;
end;
$$;
update private.hr_retention_kinds set purge_fn = 'hr_purge_cases' where kind = 'cases';

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p
           where p.pronamespace = 'private'::regnamespace and (p.proname ~ '^hr_case' or p.proname in ('hr_can_open_case', 'tg_hr_case_handler_left', 'hr_purge_cases')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ '^hr_cases?(_|$)' loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
