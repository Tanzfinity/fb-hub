-- Taventra Hub · The shared example: its people and its spa consultations are read-only too (review of the owner's decisions of 30/12/2026).
-- One visitor could delete all of its people (their pay, letters and goals then show for nobody), end their access or write a real phone number
-- down; and, now without two-step sign-in, switch spa consultations off, have the answers kept for a month only, or publish forms with their own words.
-- Rota, tasks, checklists, departments and the other spa settings are writable as before; so are the jobs, the builder and other demos.
-- Tests: supabase/tests/demo_two_step_test.sql (T17, T18). Roll back: docs/rollback/2027-01-18-owner-decisions-review.sql

create trigger aa_shared_demo before update or delete on public.memberships for each row execute function private.shared_demo_read_only();
create trigger aa_shared_demo before insert or update or delete on public.staff_profiles for each row execute function private.shared_demo_read_only();
create trigger aa_shared_demo before insert or update or delete on public.spa_consult_form_versions for each row execute function private.shared_demo_read_only();
create trigger aa_shared_demo before insert or update or delete on public.spa_consent_form_versions for each row execute function private.shared_demo_read_only();
create trigger aa_shared_demo before insert or update or delete on public.spa_consents for each row execute function private.shared_demo_read_only();
create trigger aa_shared_demo before update of consult_enabled, consult_retention_months, dpia_signed_off_at, dpia_signed_off_by on public.spa_settings
  for each row execute function private.shared_demo_read_only();
