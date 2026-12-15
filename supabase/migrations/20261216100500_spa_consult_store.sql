-- Taventra Hub · Spa & Wellness v0 (Task 3): the protected consultation store.
--  * Health answers and the therapist's decision note are personal data of a special
--    category. They live only in private.spa_consultations, encrypted with the Vault key
--    spa_field_key (the hr_field_key pattern), and are reached only through the
--    spa_consult_* functions below. Nobody signed in has any grant on the private tables.
--  * Every call needs spa.consult where the booking is (module, property, Spa department)
--    and a two-step sign-in (aal2). A refused call raises 42501 before anything is logged.
--  * The gate: entering answers and recording decisions stay switched off until someone
--    with spa.manage (and aal2) records the business's own DPIA sign-off and how long answers
--    are kept (spa_set_consultations). Reading, export and erase work while switched off.
--  * private.spa_access_log records who entered, opened, decided, exported, erased or purged
--    which booking's consultation, never the answers. It cannot be updated. It is read with
--    audit.view and aal2 (spa_consult_log).
--  * Retention: purge_after = entry date (London) + the retention months in force at entry;
--    private.spa_consult_purge clears answers and notes once that date is reached (the daily
--    job is in the next migration). The decision itself stays with the booking.
--  * Answers and notes never appear in errors, events, notifications, reports or the
--    Manager Assistant. Taventra keeps the answers; the therapist decides.
-- Tests: supabase/tests/spa_consult_test.sql (C1–C10).

-- The encryption key (random, generated here; it never appears in the repository) ---------
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'spa_field_key') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'base64'),
      'spa_field_key',
      'Taventra Hub: encrypts spa consultation answers and notes (private.spa_consultations)');
  end if;
end $$;

create or replace function private.spa_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select ds.decrypted_secret from vault.decrypted_secrets ds where ds.name = 'spa_field_key';
$$;
revoke all on function private.spa_key() from public, anon, authenticated;

-- Tables (private schema: not reachable through the API) ----------------------------------
create table private.spa_consultations (
  appointment_id uuid primary key references public.spa_appointments (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  form_version_id uuid not null references public.spa_consult_form_versions (id) on delete cascade,
  answers_enc bytea,
  decision text check (decision in ('go_ahead', 'go_ahead_with_changes', 'do_not_treat')),
  decision_note_enc bytea,
  entered_by uuid references public.profiles (id) on delete set null,
  entered_at timestamptz not null default now(),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  purge_after date not null
);
create index spa_consultations_org_idx on private.spa_consultations (organisation_id);
create index spa_consultations_form_idx on private.spa_consultations (form_version_id);
create index spa_consultations_entered_by_idx on private.spa_consultations (entered_by);
create index spa_consultations_decided_by_idx on private.spa_consultations (decided_by);
create index spa_consultations_purge_idx on private.spa_consultations (purge_after)
  where answers_enc is not null or decision_note_enc is not null;
alter table private.spa_consultations enable row level security;
revoke all on private.spa_consultations from public, anon, authenticated;

create table private.spa_access_log (
  id bigint generated always as identity primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  appointment_id uuid not null, -- no foreign key: the record outlives the booking
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null check (action in ('entered', 'opened', 'decided', 'purged', 'exported', 'erased')),
  at timestamptz not null default clock_timestamp()
);
create index spa_access_log_org_at_idx on private.spa_access_log (organisation_id, at desc);
create index spa_access_log_appt_idx on private.spa_access_log (appointment_id);
create index spa_access_log_actor_idx on private.spa_access_log (actor_id);
alter table private.spa_access_log enable row level security;
revoke all on private.spa_access_log from public, anon, authenticated;

-- Append-only: no row is ever changed (deleting goes only with the business).
create or replace function private.spa_access_log_no_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'The consultation access log cannot be changed.' using errcode = '55000';
end;
$$;
revoke all on function private.spa_access_log_no_update() from public;
create trigger spa_access_log_no_update before update on private.spa_access_log
  for each row execute function private.spa_access_log_no_update();

-- Helpers ------------------------------------------------------------------------------------
create or replace function private.spa_consult_log_add(p_org uuid, p_appt uuid, p_action text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.spa_access_log (organisation_id, appointment_id, actor_id, action)
  values (p_org, p_appt, (select auth.uid()), p_action);
$$;
revoke all on function private.spa_consult_log_add(uuid, uuid, text) from public;

-- The appointment, if the caller holds spa.consult where it is and signed in with two steps.
create or replace function private.require_spa_consult(p_org uuid, p_appt uuid)
returns public.spa_appointments
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.spa_appointments;
begin
  select * into a from public.spa_appointments x where x.id = p_appt and x.organisation_id = p_org;
  if a.id is null or not private.session_is_aal2()
     or not coalesce(private.spa_can_at(p_org, a.location_id, a.department_id, 'spa.consult'), false) then
    raise exception 'You cannot open this consultation.' using errcode = '42501';
  end if;
  return a;
end;
$$;
revoke all on function private.require_spa_consult(uuid, uuid) from public;

create or replace function private.spa_consult_gate(p_location uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not coalesce((select s.consult_enabled from public.spa_settings s where s.location_id = p_location), false) then
    raise exception 'Consultations are switched off until the DPIA is signed off.' using errcode = '55000';
  end if;
end;
$$;
revoke all on function private.spa_consult_gate(uuid) from public;

-- The consultation as the caller may see it (decrypted). Logs nothing.
create or replace function private.spa_consult_view(p_appt uuid, p_location uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c private.spa_consultations;
  v_questions jsonb;
begin
  select * into c from private.spa_consultations x where x.appointment_id = p_appt;
  if c.appointment_id is not null then
    select f.questions into v_questions from public.spa_consult_form_versions f where f.id = c.form_version_id;
  else
    select f.questions into v_questions from public.spa_consult_form_versions f
    where f.location_id = p_location order by f.version desc limit 1;
  end if;
  return jsonb_build_object(
    'questions', coalesce(v_questions, '[]'::jsonb),
    'answers', case when c.answers_enc is null then null
                    else extensions.pgp_sym_decrypt(c.answers_enc, private.spa_key())::jsonb end,
    'decision', c.decision,
    'note', case when c.decision_note_enc is null then null
                 else extensions.pgp_sym_decrypt(c.decision_note_enc, private.spa_key()) end,
    'entered_at', c.entered_at,
    'decided_at', c.decided_at,
    'purge_after', c.purge_after);
end;
$$;
revoke all on function private.spa_consult_view(uuid, uuid) from public;

-- The gate ------------------------------------------------------------------------------------
create or replace function public.spa_set_consultations(p_org uuid, p_location uuid, p_enabled boolean,
  p_retention_months integer, p_dpia_signed_off boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.spa_require_manage(p_org, p_location);
  if not private.session_is_aal2() then
    raise exception 'Sign in with two steps to change consultations.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.spa_settings s where s.location_id = p_location and s.organisation_id = p_org) then
    raise exception 'Save the spa settings first.' using errcode = '55000';
  end if;
  if coalesce(p_enabled, false) then
    if not coalesce(p_dpia_signed_off, false) then
      raise exception 'Record the DPIA sign-off first.' using errcode = '22023';
    end if;
    if p_retention_months is null or p_retention_months not between 1 and 120 then
      raise exception 'Choose how long to keep answers (1 to 120 months).' using errcode = '22023';
    end if;
    update public.spa_settings
    set consult_enabled = true, consult_retention_months = p_retention_months,
        dpia_signed_off_at = now(), dpia_signed_off_by = (select auth.uid())
    where location_id = p_location and organisation_id = p_org;
  else
    update public.spa_settings set consult_enabled = false
    where location_id = p_location and organisation_id = p_org;
  end if;
end;
$$;

-- Enter, open, decide -------------------------------------------------------------------------
create or replace function public.spa_consult_enter(p_org uuid, p_appointment uuid, p_answers jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.spa_appointments;
  f public.spa_consult_form_versions;
  v_months integer;
  k text;
  v jsonb;
  q jsonb;
begin
  a := private.require_spa_consult(p_org, p_appointment);
  perform private.spa_consult_gate(a.location_id);
  if a.treatment_id is null or not exists (select 1 from public.spa_treatments t
                                           where t.id = a.treatment_id and t.needs_consultation) then
    raise exception 'This treatment does not need a consultation.' using errcode = '55000';
  end if;
  if exists (select 1 from private.spa_consultations c where c.appointment_id = a.id and c.decision is not null) then
    raise exception 'The therapist has decided; the answers cannot be changed.' using errcode = '55000';
  end if;
  select * into f from public.spa_consult_form_versions x
  where x.location_id = a.location_id order by x.version desc limit 1;
  if f.id is null then
    raise exception 'Publish a consultation form first.' using errcode = '55000';
  end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception 'The answers do not match the form.' using errcode = '22023';
  end if;
  for k, v in select * from jsonb_each(p_answers) loop
    select x into q from jsonb_array_elements(f.questions) x where x ->> 'id' = k;
    if q is null
       or (q ->> 'type' = 'yes_no' and jsonb_typeof(v) not in ('boolean', 'null'))
       or (q ->> 'type' = 'text' and (jsonb_typeof(v) not in ('string', 'null')
                                      or char_length(v #>> '{}') > 2000)) then
      raise exception 'The answers do not match the form.' using errcode = '22023';
    end if;
  end loop;
  select s.consult_retention_months into v_months from public.spa_settings s where s.location_id = a.location_id;
  insert into private.spa_consultations as c (appointment_id, organisation_id, form_version_id, answers_enc,
    entered_by, entered_at, purge_after)
  values (a.id, p_org, f.id, extensions.pgp_sym_encrypt(p_answers::text, private.spa_key()),
    (select auth.uid()), now(),
    ((now() at time zone 'Europe/London')::date + make_interval(months => v_months))::date)
  on conflict (appointment_id) do update
    set form_version_id = excluded.form_version_id, answers_enc = excluded.answers_enc,
        entered_by = excluded.entered_by, entered_at = excluded.entered_at, purge_after = excluded.purge_after;
  perform private.spa_consult_log_add(p_org, a.id, 'entered');
end;
$$;

create or replace function public.spa_consult_open(p_org uuid, p_appointment uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.spa_appointments;
begin
  a := private.require_spa_consult(p_org, p_appointment);
  if exists (select 1 from private.spa_consultations c where c.appointment_id = a.id) then
    perform private.spa_consult_log_add(p_org, a.id, 'opened');
  end if;
  return private.spa_consult_view(a.id, a.location_id);
end;
$$;

create or replace function public.spa_consult_decide(p_org uuid, p_appointment uuid, p_decision text, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.spa_appointments;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  a := private.require_spa_consult(p_org, p_appointment);
  perform private.spa_consult_gate(a.location_id);
  if p_decision is null or p_decision not in ('go_ahead', 'go_ahead_with_changes', 'do_not_treat') then
    raise exception 'Choose a decision.' using errcode = '22023';
  end if;
  if char_length(v_note) > 1000 then
    raise exception 'Keep the note to 1,000 characters.' using errcode = '22023';
  end if;
  update private.spa_consultations c
  set decision = p_decision,
      decision_note_enc = case when v_note is null then null
                               else extensions.pgp_sym_encrypt(v_note, private.spa_key()) end,
      decided_by = (select auth.uid()), decided_at = now()
  where c.appointment_id = a.id and c.answers_enc is not null;
  if not found then
    raise exception 'Enter the consultation first.' using errcode = '55000';
  end if;
  perform private.spa_consult_log_add(p_org, a.id, 'decided');
end;
$$;

-- Export (subject access) and erase (on request) ------------------------------------------------
create or replace function public.spa_consult_export(p_org uuid, p_appointment uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.spa_appointments;
begin
  a := private.require_spa_consult(p_org, p_appointment);
  if not exists (select 1 from private.spa_consultations c where c.appointment_id = a.id) then
    raise exception 'There is no consultation for this booking.' using errcode = '55000';
  end if;
  perform private.spa_consult_log_add(p_org, a.id, 'exported');
  return private.spa_consult_view(a.id, a.location_id) || jsonb_build_object(
    'guest_name', a.guest_name,
    'starts_at', a.starts_at,
    'treatment', (select t.name from public.spa_treatments t where t.id = a.treatment_id),
    'exported_at', now());
end;
$$;

create or replace function public.spa_consult_erase(p_org uuid, p_appointment uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.spa_appointments;
begin
  a := private.require_spa_consult(p_org, p_appointment);
  update private.spa_consultations c set answers_enc = null, decision_note_enc = null
  where c.appointment_id = a.id;
  if not found then
    raise exception 'There is no consultation for this booking.' using errcode = '55000';
  end if;
  perform private.spa_consult_log_add(p_org, a.id, 'erased');
end;
$$;

-- The access log (audit.view + aal2) ------------------------------------------------------------
create or replace function public.spa_consult_log(p_org uuid, p_from date, p_to date)
returns table (at timestamptz, action text, appointment_id uuid, actor_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.module_member(p_org, 'spa') and private.has_permission(p_org, 'audit.view')
          and private.session_is_aal2()) then
    raise exception 'You cannot read the consultation log.' using errcode = '42501';
  end if;
  return query
    select l.at, l.action, l.appointment_id, coalesce(p.full_name, '')
    from private.spa_access_log l
    left join public.profiles p on p.id = l.actor_id
    where l.organisation_id = p_org
      and (l.at at time zone 'Europe/London')::date between p_from and p_to
    order by l.at desc, l.id desc
    limit 1000;
end;
$$;

-- Retention purge (run daily by the job in the next migration) ------------------------------------
create or replace function private.spa_consult_purge(p_today date)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  with gone as (
    update private.spa_consultations c set answers_enc = null, decision_note_enc = null
    where c.purge_after <= p_today and (c.answers_enc is not null or c.decision_note_enc is not null)
    returning c.organisation_id, c.appointment_id
  ), logged as (
    insert into private.spa_access_log (organisation_id, appointment_id, actor_id, action)
    select g.organisation_id, g.appointment_id, null, 'purged' from gone g
    returning 1
  )
  select count(*) into n from logged;
  return n;
end;
$$;
revoke all on function private.spa_consult_purge(date) from public, anon, authenticated;

-- Status (extends Task 2): the stage only, never the answers or the decision ----------------------
create or replace function public.spa_consult_status(p_org uuid, p_appointment uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.spa_appointments;
  c private.spa_consultations;
begin
  a := private.require_spa_appt(p_org, p_appointment, array['spa.view', 'spa.book', 'spa.manage', 'spa.consult']);
  if a.treatment_id is null or not exists (select 1 from public.spa_treatments t
                                           where t.id = a.treatment_id and t.needs_consultation) then
    return 'not_needed';
  end if;
  select * into c from private.spa_consultations x where x.appointment_id = a.id;
  if c.decision is not null then
    return 'decided';
  elsif c.answers_enc is not null then
    return 'entered';
  end if;
  return 'not_started';
end;
$$;

do $g$
declare
  f text;
begin
  foreach f in array array[
    'public.spa_set_consultations(uuid, uuid, boolean, integer, boolean)',
    'public.spa_consult_enter(uuid, uuid, jsonb)',
    'public.spa_consult_open(uuid, uuid)',
    'public.spa_consult_decide(uuid, uuid, text, text)',
    'public.spa_consult_export(uuid, uuid)',
    'public.spa_consult_erase(uuid, uuid)',
    'public.spa_consult_log(uuid, date, date)',
    'public.spa_consult_status(uuid, uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end
$g$;
