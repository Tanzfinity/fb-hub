-- Taventra Hub · Spa booking review fix I1 (22/12/2026): guest contact details are for spa.book only.
-- Design §4.3: contact details are seen by spa.book within the spa's department. Before, the table-wide SELECT grant
-- let anyone the row policy admits (spa.view, spa.consult) read guest_email, guest_phone and notes directly.
--  * spa_bookings and spa_waitlist: the table-wide SELECT goes; signed-in users get SELECT on every other column.
--    cancel_token_hash (online bookings, Phase 2) is not readable either. A new column needs its own grant.
--  * public.spa_booking_contact(org, booking) and public.spa_waitlist_contact(org, ids) return those columns to
--    spa.book where the row is (property and department, private.spa_can_at); otherwise 42501 / no row.
-- Definer functions (export, erase, purge, Action Centre) are unchanged.
-- Tests: supabase/tests/spa_booking_test.sql (I1).

revoke select on public.spa_bookings, public.spa_waitlist from authenticated;
grant select (id, organisation_id, location_id, department_id, ref, status, source, guest_name, guest_stay_ref,
  party_size, package_id, payment, total_pence, vat_pence, voucher_id, posted_to_room_at, created_by, created_at,
  updated_at, balance_method) on public.spa_bookings to authenticated;
grant select (id, organisation_id, location_id, department_id, on_date, treatment_id, package_id, earliest, latest,
  guest_name, status, created_by, created_at, updated_at) on public.spa_waitlist to authenticated;

create or replace function public.spa_booking_contact(p_org uuid, p_booking uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  b public.spa_bookings;
begin
  select * into b from public.spa_bookings x where x.id = p_booking and x.organisation_id = p_org;
  if b.id is null or not coalesce(private.spa_can_at(p_org, b.location_id, b.department_id, 'spa.book'), false) then
    raise exception 'You cannot see this guest''s contact details.' using errcode = '42501';
  end if;
  return jsonb_build_object('guest_email', b.guest_email, 'guest_phone', b.guest_phone, 'notes', b.notes);
end;
$$;
revoke all on function public.spa_booking_contact(uuid, uuid) from public, anon;
grant execute on function public.spa_booking_contact(uuid, uuid) to authenticated;

-- Up to 200 entries at once (the waitlist page's limit); rows the caller cannot book for are left out.
create or replace function public.spa_waitlist_contact(p_org uuid, p_ids uuid[])
returns table (id uuid, guest_email text, guest_phone text, notes text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_org is null or not private.module_member(p_org, 'spa') or not private.has_permission(p_org, 'spa.book') then
    raise exception 'You cannot see guests'' contact details.' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_ids), 0) > 200 then
    raise exception 'Ask for up to 200 entries at a time.' using errcode = '22023';
  end if;
  return query
  select w.id, w.guest_email, w.guest_phone, w.notes
  from public.spa_waitlist w
  where w.organisation_id = p_org and w.id = any (p_ids)
    and private.spa_can_at(p_org, w.location_id, w.department_id, 'spa.book');
end;
$$;
revoke all on function public.spa_waitlist_contact(uuid, uuid[]) from public, anon;
grant execute on function public.spa_waitlist_contact(uuid, uuid[]) to authenticated;
