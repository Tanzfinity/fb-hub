-- Taventra Hub · Spa booking Phase 1, Task 6: guest contact retention, export and erase (21/12/2026).
-- Plan: docs/superpowers/plans/2026-12-21-spa-booking.md (Task 6). Design: docs/superpowers/specs/2026-12-21-spa-booking-design.md.
--  * private.spa_guest_purge(p_today) blanks the guest's name (to '—'), email, phone, stay reference and notes on
--    a booking and its appointments once its last appointment ended more than the spa's guest_retention_months
--    (default 24) before p_today. Prices, VAT, times and statuses stay for the business records. Waitlist rows go
--    30 days after their date. It runs inside the existing daily consultation purge job (no new schedule).
--  * public.spa_booking_export / public.spa_booking_erase (spa.manage where the booking is) answer a guest's
--    access or erasure request; both are written to private.spa_access_log, which now also takes a booking id.
-- Tests: supabase/tests/spa_booking_test.sql (G1–G4).

-- The access log takes booking rows as well as consultation rows ----------------------------------------
alter table private.spa_access_log alter column appointment_id drop not null;
alter table private.spa_access_log add column booking_id uuid; -- no foreign key: the record outlives the booking
alter table private.spa_access_log
  add constraint spa_access_log_subject_check check (appointment_id is not null or booking_id is not null);
create index spa_access_log_booking_idx on private.spa_access_log (booking_id) where booking_id is not null;

-- Blank one booking's guest details (shared by the purge and the erase) ---------------------------------
create or replace function private.spa_blank_booking_guest(p_booking uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.spa_bookings b
     set guest_name = '—', guest_email = null, guest_phone = null, notes = null,
         -- a room charge must keep a stay reference, so it is blanked to the same mark as the name
         guest_stay_ref = case when b.payment = 'room_charge' then '—' else null end,
         updated_at = now()
   where b.id = p_booking;
  update public.spa_appointments a
     set guest_name = case when a.guest_name is null then null else '—' end,
         guest_label = null, guest_stay_ref = null, updated_at = now()
   where a.booking_id = p_booking;
$$;
revoke all on function private.spa_blank_booking_guest(uuid) from public, anon, authenticated;

-- Retention purge ------------------------------------------------------------------------------------
create or replace function private.spa_guest_purge(p_today date)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select b.id, b.organisation_id
    from public.spa_bookings b
    left join public.spa_settings s on s.location_id = b.location_id
    where (b.guest_name <> '—' or b.guest_email is not null or b.guest_phone is not null or b.notes is not null)
      and (select max(a.ends_at) from public.spa_appointments a where a.booking_id = b.id)
          < ((p_today - make_interval(months => coalesce(s.guest_retention_months, 24)))::timestamp
             at time zone 'Europe/London')
  loop
    perform private.spa_blank_booking_guest(r.id);
    insert into private.spa_access_log (organisation_id, booking_id, actor_id, action)
    values (r.organisation_id, r.id, null, 'purged');
    n := n + 1;
  end loop;
  delete from public.spa_waitlist w where w.on_date < p_today - 30;
  return n;
end;
$$;
revoke all on function private.spa_guest_purge(date) from public, anon, authenticated;

-- The daily job (spa-consult-purge, 04:33) also clears guest details. Body as in 20261216100500, plus the call.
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
  perform private.spa_guest_purge(p_today);
  return n;
end;
$$;
revoke all on function private.spa_consult_purge(date) from public, anon, authenticated;

-- The booking, if the caller holds spa.manage where it is ---------------------------------------------
create or replace function private.spa_require_booking_manage(p_org uuid, p_booking uuid)
returns public.spa_bookings
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  b public.spa_bookings;
begin
  select * into b from public.spa_bookings x where x.id = p_booking and x.organisation_id = p_org;
  if not found or not coalesce(private.spa_can_at(p_org, b.location_id, b.department_id, 'spa.manage'), false) then
    raise exception 'You cannot see this guest''s details.' using errcode = '42501';
  end if;
  return b;
end;
$$;
revoke all on function private.spa_require_booking_manage(uuid, uuid) from public, anon, authenticated;

-- Export (a guest's access request) ------------------------------------------------------------------
create or replace function public.spa_booking_export(p_org uuid, p_booking uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.spa_bookings;
  lines jsonb;
begin
  b := private.spa_require_booking_manage(p_org, p_booking);
  select coalesce(jsonb_agg(jsonb_build_object(
           'treatment', t.name, 'guest_label', a.guest_label, 'starts_at', a.starts_at, 'ends_at', a.ends_at,
           'status', a.status, 'price_pence', a.price_pence) order by a.starts_at, a.id), '[]'::jsonb)
    into lines
  from public.spa_appointments a
  left join public.spa_treatments t on t.id = a.treatment_id
  where a.booking_id = b.id;
  insert into private.spa_access_log (organisation_id, booking_id, actor_id, action)
  values (p_org, b.id, (select auth.uid()), 'exported');
  return jsonb_build_object(
    'ref', b.ref, 'status', b.status, 'source', b.source, 'created_at', b.created_at,
    'guest_name', b.guest_name, 'guest_email', b.guest_email, 'guest_phone', b.guest_phone,
    'guest_stay_ref', b.guest_stay_ref, 'party_size', b.party_size, 'notes', b.notes,
    'payment', b.payment, 'total_pence', b.total_pence, 'vat_pence', b.vat_pence, 'lines', lines);
end;
$$;
revoke all on function public.spa_booking_export(uuid, uuid) from public, anon;
grant execute on function public.spa_booking_export(uuid, uuid) to authenticated;

-- Erase (a guest's erasure request): blanks now what the purge would blank later ------------------------
create or replace function public.spa_booking_erase(p_org uuid, p_booking uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.spa_bookings;
begin
  b := private.spa_require_booking_manage(p_org, p_booking);
  perform private.spa_blank_booking_guest(b.id);
  insert into private.spa_access_log (organisation_id, booking_id, actor_id, action)
  values (p_org, b.id, (select auth.uid()), 'erased');
end;
$$;
revoke all on function public.spa_booking_erase(uuid, uuid) from public, anon;
grant execute on function public.spa_booking_erase(uuid, uuid) to authenticated;

-- Guest details never reach the audit log (audit.view holders read it, and an erase must not leave a copy).
-- The triggers name the columns to leave out (see 20261210100600_audit_redact_internal_note.sql); copies
-- already made are scrubbed.
drop trigger spa_bookings_audit on public.spa_bookings;
create trigger spa_bookings_audit after insert or update or delete on public.spa_bookings
  for each row execute function private.audit_row_change('organisation_id', 'guest_name', 'guest_email',
    'guest_phone', 'guest_stay_ref', 'notes', 'cancel_token_hash');
drop trigger spa_appointments_audit on public.spa_appointments;
create trigger spa_appointments_audit after insert or update on public.spa_appointments
  for each row execute function private.audit_row_change('organisation_id', 'guest_name', 'guest_stay_ref',
    'guest_label');
update public.audit_logs
set changes = changes - array['guest_name', 'guest_email', 'guest_phone', 'guest_stay_ref', 'notes',
                              'cancel_token_hash', 'guest_label']
where entity_type in ('spa_bookings', 'spa_appointments')
  and changes ?| array['guest_name', 'guest_email', 'guest_phone', 'guest_stay_ref', 'notes',
                       'cancel_token_hash', 'guest_label'];
