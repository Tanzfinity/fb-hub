-- Bug scan, second round (04/12/2026).
-- 3. Internal functions -------------------------------------------------------------
-- private.membership_org() is SECURITY DEFINER and returned the business of any
-- membership id, across businesses. It now answers only for the caller's own
-- businesses. Helpers that signed-out visitors could call are revoked from anon.
create or replace function private.membership_org(member uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.organisation_id from public.memberships m
  where m.id = member
    -- Inside SECURITY DEFINER current_user is the owner, so test the signed-in
    -- person instead (no one signed in: scheduled jobs and our own functions).
    and ((select auth.uid()) is null
         or m.organisation_id in (select private.rls_member_orgs()));
$$;
do $$
declare f text;
begin
  foreach f in array array[
    'private.membership_org(uuid)', 'private.hr_can(uuid, text)', 'private.session_is_aal2()',
    'private.mask_ni(text)', 'private.normalise_ni(text)', 'private.action_operational_kinds()',
    'private.valid_rota_rules(jsonb)', 'private.fs_period_end(text, date)',
    'private.fs_period_start(text, date)', 'private.action_settings_stamp()',
    'private.certificate_before_write()', 'private.onboarding_progress_before_insert()',
    'private.rota_touch_updated()', 'private.shift_log()', 'private.shift_track_changes()',
    'private.shift_week_lock()', 'private.staff_skill_before_write()']
  loop
    execute format('revoke execute on function %s from public, anon', f);
  end loop;
end $$;
revoke execute on function private.shift_version(public.shifts) from public, anon;
grant execute on function private.membership_org(uuid), private.hr_can(uuid, text), private.session_is_aal2(),
  private.mask_ni(text), private.normalise_ni(text), private.action_operational_kinds(),
  private.valid_rota_rules(jsonb), private.fs_period_end(text, date), private.fs_period_start(text, date),
  private.shift_version(public.shifts) to authenticated;
revoke execute on function public.fs_cleaning_schedule(uuid, date, date) from public, anon;

