-- Bug fix (security): eight tables kept Supabase's default grants.
--
-- staff_profiles, onboarding_steps, onboarding_progress, certificates, skills,
-- staff_skills, access_grants and access_requests never had "revoke all", so
-- anon and authenticated still held every table privilege, including
-- TRUNCATE (which RLS does not stop) and UPDATE of every column (which made the
-- column grants meaningless, e.g. certificates.source could be rewritten).
-- Revoke everything, then grant back exactly what the original migrations
-- intended (20261201200340_p4_permissions_and_staff, 20261202005507_access_and_demo).

revoke all on public.staff_profiles, public.onboarding_steps, public.onboarding_progress,
  public.certificates, public.skills, public.staff_skills,
  public.access_grants, public.access_requests
  from anon, authenticated;

grant select on public.staff_profiles, public.onboarding_steps, public.onboarding_progress,
  public.certificates, public.skills, public.staff_skills to authenticated;
grant insert (membership_id, organisation_id, job_title, employment_type, start_date, phone, notes)
  on public.staff_profiles to authenticated;
grant update (job_title, employment_type, start_date, phone, notes) on public.staff_profiles to authenticated;
grant insert (organisation_id, title, position) on public.onboarding_steps to authenticated;
grant update (title, position, archived_at) on public.onboarding_steps to authenticated;
grant insert (organisation_id, membership_id, step_id) on public.onboarding_progress to authenticated;
grant delete on public.onboarding_progress to authenticated;
grant insert (organisation_id, membership_id, name, issuer, issued_on, expires_on) on public.certificates to authenticated;
grant update (name, issuer, issued_on, expires_on) on public.certificates to authenticated;
grant delete on public.certificates to authenticated;
grant insert (organisation_id, name) on public.skills to authenticated;
grant update (name, archived_at) on public.skills to authenticated;
grant insert (organisation_id, membership_id, skill_id, level) on public.staff_skills to authenticated;
grant update (level) on public.staff_skills to authenticated;
grant delete on public.staff_skills to authenticated;

grant select, insert, delete on public.access_grants to authenticated;
grant select on public.access_requests to authenticated;
grant update (status, handled_by, handled_at) on public.access_requests to authenticated;
