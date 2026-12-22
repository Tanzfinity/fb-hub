-- Taventra Hub · Spa diary board, S1 follow-up: a guest's export says when they confirmed the booking.
--  * public.spa_booking_export gains confirmed_at (null when not confirmed). Who recorded it is left out: the export names
--    no member of staff. Previous definition: 20261222100800_spa_guest_retention.sql.
-- Reverse: docs/rollback/2026-12-22-spa-diary-board.sql. Tests: supabase/tests/spa_diary_board_test.sql (E).

CREATE OR REPLACE FUNCTION public.spa_booking_export(p_org uuid, p_booking uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    'payment', b.payment, 'total_pence', b.total_pence, 'vat_pence', b.vat_pence, 'confirmed_at', b.confirmed_at,
    'lines', lines);
end;
$function$;
