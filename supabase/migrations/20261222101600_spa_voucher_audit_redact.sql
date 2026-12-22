-- Taventra Hub · Spa booking review fix M7 (22/12/2026): voucher codes and buyer names stay out of the audit log.
-- A voucher code is a bearer value (whoever has it can spend it) and the buyer's name is personal data; the audit
-- log is read by audit.view holders and outlives the voucher. The trigger now names the columns to leave out (as
-- 20261222100800 did for bookings) and copies already made are scrubbed.
-- Tests: supabase/tests/spa_booking_test.sql (M7).

drop trigger spa_vouchers_audit on public.spa_vouchers;
create trigger spa_vouchers_audit after insert or update or delete on public.spa_vouchers
  for each row execute function private.audit_row_change('organisation_id', 'code', 'buyer_name');
update public.audit_logs
set changes = changes - array['code', 'buyer_name']
where entity_type = 'spa_vouchers' and changes ?| array['code', 'buyer_name'];
