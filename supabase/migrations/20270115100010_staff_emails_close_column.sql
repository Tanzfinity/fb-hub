-- Taventra Hub · Colleagues' email addresses, release 2: the column is closed (29/12/2026).
-- Plan: docs/superpowers/plans/2026-12-22-staff-emails-privacy.md, step 6. Release 1 (20261224010000, 20261224010010) went live on 23/12/2026.
--
--  * Signed-in people could still read every colleague's address with a direct call, although no screen does it since release 1.
--  * A column can't be taken out of a whole-table grant: the table's grant goes, and every other column is given back.
--  * Addresses come from staff_emails() and my_email(), which check who asks. Names, photos and languages stay readable, and
--    which rows somebody sees (the policies) and what they can change don't move.
--  * A column added to profiles later needs its own grant.
-- Rollback: docs/rollback/2026-12-29-staff-emails-release-2.sql. Tests: supabase/tests/staff_emails_test.sql (E7).

revoke select on public.profiles from authenticated;
grant select (id, full_name, preferred_name, preferred_locale, avatar_path, created_at, updated_at) on public.profiles to authenticated;
