-- Taventra Hub · Events online enquiries 2/5: what a visitor sends, and the manager's answer.
-- Plan: docs/superpowers/plans/2026-12-25-events-enquiries.md. Tests: supabase/tests/events_enquiries_test.sql (Q2–Q10, Q12, Q14).
--  * public.ev_enquiries: apart from real bookings, because anyone can send one. Read by the people who run events at
--    the property. The audit log keeps who answered and when, never the visitor's details or message.
--  * ev_public_form / _frame / _challenge / _enquire: all a visitor can call.
--  * ev_answer_enquiry, ev_book_enquiry (events.manage): an enquiry never holds a room; a booking made from one starts
--    with the status "enquiry", through ev_save_event, in the same transaction as the answer.
--  * private.ev_enquiries_purge, nightly at 04:51.
-- Errors: EV404 not open, EV429 too many, 22023 not valid.

create table public.ev_enquiries (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  ref text not null,
  status text not null default 'new' check (status in ('new', 'booked', 'declined', 'spam')),
  event_type text not null check (event_type in
    ('wedding', 'private_dining', 'party', 'conference', 'meeting', 'funeral', 'christmas', 'other')),
  wanted_on date not null,
  date_flexible boolean not null default false,
  start_time time,
  guests integer not null check (guests between 1 and 10000),
  name text not null check (char_length(name) between 1 and 80),
  email text not null check (char_length(email) <= 200),
  phone text not null check (char_length(phone) <= 30),
  company text check (char_length(company) <= 120),
  message text check (char_length(message) <= 1500),
  event_id uuid,
  answered_by uuid references public.profiles (id) on delete set null,
  answered_at timestamptz,
  -- kept when a declined enquiry is put back, so that the report shows the time to the first answer
  first_answered_at timestamptz,
  created_at timestamptz not null default now(),
  unique (organisation_id, ref),
  check ((status = 'new') = (answered_at is null)),
  check (event_id is null or status = 'booked'),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (event_id, organisation_id) references public.ev_events (id, organisation_id) on delete set null (event_id)
);
create index ev_enquiries_location_idx on public.ev_enquiries (location_id, organisation_id, created_at);
create index ev_enquiries_waiting_idx on public.ev_enquiries (organisation_id, created_at) where status = 'new';
create index ev_enquiries_event_idx on public.ev_enquiries (event_id, organisation_id);
create index ev_enquiries_answered_by_idx on public.ev_enquiries (answered_by);
create trigger ev_enquiries_audit after insert or update or delete on public.ev_enquiries
  for each row execute function private.audit_row_change('organisation_id', 'name', 'email', 'phone', 'company', 'message');

alter table public.ev_enquiries enable row level security;
revoke all on public.ev_enquiries from anon, authenticated;
grant select on public.ev_enquiries to authenticated;
create policy "Events managers can view enquiries at their properties"
  on public.ev_enquiries for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and coalesce((organisation_id, location_id) in
                 (select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('events') k), false)
  );

create function public.ev_public_form(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('venue', l.name, 'business', o.name, 'phone', s.phone, 'intro', s.intro,
    'privacy_url', s.privacy_url, 'accent', s.accent, 'theme', s.theme, 'demo', o.is_demo)
  from private.ev_online_location(p_slug) x
  join public.ev_online_settings s on s.location_id = x.location_id
  join public.locations l on l.id = x.location_id
  join public.organisations o on o.id = x.organisation_id;
$$;
revoke all on function public.ev_public_form(text) from public;
grant execute on function public.ev_public_form(text) to anon, authenticated;

-- The websites that may frame this property's form; none when it is not open.
create function public.ev_public_frame(p_slug text)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(s.origin order by s.origin), '{}')
  from private.ev_online_location(p_slug) l join public.ev_online_sites s on s.location_id = l.location_id;
$$;
revoke all on function public.ev_public_frame(text) from public;
grant execute on function public.ev_public_frame(text) to anon, authenticated;

create function public.ev_public_challenge()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.access_challenge() || jsonb_build_object('bits', private.access_challenge_bits() + 1);
$$;
revoke all on function public.ev_public_challenge() from public;
grant execute on function public.ev_public_challenge() to anon, authenticated;

create function private.ev_new_ref(p_org uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_chars constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  v_ref text;
begin
  loop
    v_ref := 'EV-';
    for i in 1..5 loop
      v_ref := v_ref || substr(v_chars, 1 + floor(random() * char_length(v_chars))::int, 1);
    end loop;
    exit when not exists (select 1 from public.ev_enquiries e where e.organisation_id = p_org and e.ref = v_ref);
  end loop;
  return v_ref;
end;
$$;
revoke all on function private.ev_new_ref(uuid) from public, anon, authenticated;

create function public.ev_public_enquire(p_slug text, p_payload jsonb, p_challenge text, p_signature text, p_solution text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
declare
  s public.ev_online_settings;
  v_type text := p_payload ->> 'event_type';
  v_on date;
  v_flexible boolean;
  v_time time;
  v_guests integer;
  v_name text := btrim(coalesce(p_payload ->> 'name', ''));
  v_email text := lower(btrim(coalesce(p_payload ->> 'email', '')));
  v_phone text := btrim(coalesce(p_payload ->> 'phone', ''));
  v_company text := nullif(btrim(coalesce(p_payload ->> 'company', '')), '');
  v_message text := nullif(btrim(replace(coalesce(p_payload ->> 'message', ''), E'\r', '')), '');
  v_today date := (now() at time zone 'Europe/London')::date;
  v_ref text;
begin
  select x.* into s from public.ev_online_settings x join private.ev_online_location(p_slug) l on l.location_id = x.location_id;
  if s.location_id is null then
    raise exception 'Online enquiries are not open.' using errcode = 'EV404';
  end if;
  begin
    v_on := (p_payload ->> 'wanted_on')::date;
    v_flexible := coalesce((p_payload ->> 'flexible')::boolean, false);
    v_time := nullif(p_payload ->> 'start_time', '')::time;
    v_guests := (p_payload ->> 'guests')::integer;
  exception when data_exception then
    raise exception 'Check the date, the time and the number of guests.' using errcode = '22023';
  end;
  if v_type is null or v_type not in ('wedding', 'private_dining', 'party', 'conference', 'meeting', 'funeral', 'christmas', 'other') then
    raise exception 'Choose the type of event.' using errcode = '22023';
  end if;
  if v_on is null or v_on < v_today or v_on > v_today + 1096 then
    raise exception 'Choose a date in the next three years.' using errcode = '22023';
  end if;
  if v_guests is null or v_guests not between 1 and 10000 then
    raise exception 'Give the number of guests.' using errcode = '22023';
  end if;
  if char_length(v_name) not between 1 and 80 or v_name ~ '[[:cntrl:]]' then
    raise exception 'Give your name (up to 80 characters).' using errcode = '22023';
  end if;
  -- the same addresses as the booking form takes, so that an enquiry can always become a booking
  if char_length(v_email) > 200 or v_email ~ '^\.|\.\.' or v_email ~ '[[:cntrl:]]'
     or v_email !~ '^[a-z0-9_''+.-]*[a-z0-9_+-]@([a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$' then
    raise exception 'The email address does not look right.' using errcode = '22023';
  end if;
  if v_phone !~ '^[0-9+() ]{5,30}$' or char_length(regexp_replace(v_phone, '\D', '', 'g')) < 7 then
    raise exception 'The phone number does not look right.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_company, '')) > 120 or coalesce(v_company, '') ~ '[[:cntrl:]]' then
    raise exception 'The company name is up to 120 characters.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_message, '')) > 1500 then
    raise exception 'The message is up to 1,500 characters.' using errcode = '22023';
  end if;
  perform private.challenge_spend(p_challenge, p_signature, p_solution, private.access_challenge_bits() + 1);

  -- From here a refusal is an answer, {"error": code}, and not an error: an error would undo the spent form check too.
  begin
    perform pg_advisory_xact_lock(hashtextextended('ev_enquiries:' || s.location_id::text, 0));
  exception when lock_not_available then
    return jsonb_build_object('error', 'EV429');
  end;
  if (select count(*) >= s.daily_limit or count(*) filter (where e.email = v_email) >= 3
      from public.ev_enquiries e where e.location_id = s.location_id and e.created_at > now() - interval '1 day') then
    return jsonb_build_object('error', 'EV429');
  end if;
  v_ref := private.ev_new_ref(s.organisation_id);
  -- only what is listed here is stored: anything else in the form is dropped
  insert into public.ev_enquiries (organisation_id, location_id, ref, event_type, wanted_on, date_flexible, start_time,
    guests, name, email, phone, company, message)
  values (s.organisation_id, s.location_id, v_ref, v_type, v_on, v_flexible, v_time, v_guests, v_name, v_email, v_phone,
    v_company, v_message);
  return jsonb_build_object('ref', v_ref);
end;
$$;
revoke all on function public.ev_public_enquire(text, jsonb, text, text, text) from public;
grant execute on function public.ev_public_enquire(text, jsonb, text, text, text) to anon, authenticated;

-- Declined or spam, or back to new. A booked enquiry has its booking and cannot be put back.
create function public.ev_answer_enquiry(p_org uuid, p_enquiry uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.ev_enquiries;
begin
  select * into q from public.ev_enquiries where id = p_enquiry and organisation_id = p_org for update;
  if q.id is null then
    raise exception 'You cannot answer this enquiry.' using errcode = '42501';
  end if;
  perform private.ev_require_manage(p_org, q.location_id);
  if p_status is null or p_status not in ('new', 'declined', 'spam') then
    raise exception 'Choose an answer.' using errcode = 'P0001';
  end if;
  if q.status = 'booked' or (q.status <> 'new' and p_status <> 'new') then
    raise exception 'This enquiry has already been answered.' using errcode = 'P0001';
  end if;
  update public.ev_enquiries set status = p_status,
    answered_by = case when p_status <> 'new' then (select auth.uid()) end,
    answered_at = case when p_status <> 'new' then now() end,
    first_answered_at = case when p_status = 'declined' then coalesce(q.first_answered_at, now()) else q.first_answered_at end
  where id = q.id;
end;
$$;
revoke all on function public.ev_answer_enquiry(uuid, uuid, text) from public, anon;
grant execute on function public.ev_answer_enquiry(uuid, uuid, text) to authenticated;

create function public.ev_book_enquiry(p_organisation_id uuid, p_enquiry_id uuid, p_space_id uuid, p_title text,
  p_event_type text, p_starts_at timestamptz, p_ends_at timestamptz, p_guests integer, p_final_numbers_due date,
  p_layout text, p_team_notes text, p_coordinator_id uuid, p_details jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.ev_enquiries;
  v_event uuid;
begin
  select * into q from public.ev_enquiries where id = p_enquiry_id and organisation_id = p_organisation_id for update;
  if q.id is null then
    raise exception 'You cannot answer this enquiry.' using errcode = '42501';
  end if;
  perform private.ev_require_manage(p_organisation_id, q.location_id);
  if q.status <> 'new' then
    raise exception 'This enquiry has already been answered.' using errcode = 'P0001';
  end if;
  v_event := public.ev_save_event(p_organisation_id, null, q.location_id, p_space_id, p_title, p_event_type, p_starts_at,
    p_ends_at, p_guests, p_final_numbers_due, p_layout, p_team_notes, p_coordinator_id, p_details);
  update public.ev_enquiries set status = 'booked', event_id = v_event, answered_by = (select auth.uid()), answered_at = now(),
    first_answered_at = coalesce(q.first_answered_at, now())
  where id = q.id;
  return v_event;
end;
$$;
revoke all on function public.ev_book_enquiry(uuid, uuid, uuid, text, text, timestamptz, timestamptz, integer, date, text, text, uuid, jsonb) from public, anon;
grant execute on function public.ev_book_enquiry(uuid, uuid, uuid, text, text, timestamptz, timestamptz, integer, date, text, text, uuid, jsonb) to authenticated;

-- Every enquiry past the business's period (a booking keeps its own details); spam 30 days after it
-- was marked, so a mistake can be put right.
create function private.ev_enquiries_purge()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from public.ev_enquiries e
  where (e.status = 'spam' and e.answered_at < now() - interval '30 days')
     or e.created_at < now() - make_interval(months => coalesce(
          (select s.retention_months from public.ev_online_settings s where s.location_id = e.location_id), 12));
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function private.ev_enquiries_purge() from public, anon, authenticated;
select cron.schedule('ev-enquiries-purge', '51 4 * * *', 'select private.ev_enquiries_purge()');
