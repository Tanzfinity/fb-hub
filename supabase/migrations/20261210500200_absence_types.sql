-- Leave by contract type (stream C), 3/7: separate absence types (owner, 09/12/2026).
-- * No-show: did not turn up and made no contact (system key no_show).
-- * Unauthorised absence: made contact, but the absence was not approved (new, unauthorised).
-- * Explained absence: unchanged (system key absence).
-- All three are unpaid and recorded only by managers (staff_can_request false).
-- Existing businesses, the same careful way as 20261203220033: the no-show default is renamed
-- only while it still has the default name; only the new type is added (`on conflict do
-- nothing`, so other defaults a business deleted stay deleted); nothing is deleted or archived,
-- and past records keep their type.

alter table public.leave_types drop constraint leave_types_system_key_check;
alter table public.leave_types add constraint leave_types_system_key_check
  check (system_key is null or system_key in
    ('holiday', 'bank_holiday', 'toil', 'compassionate', 'family', 'unpaid', 'other', 'absence', 'no_show',
     'maternity', 'paternity', 'sick', 'unauthorised'));

create or replace function private.seed_leave_types(p_org uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.leave_types
    (organisation_id, system_key, name, pay_type, uses_allowance, counts_as_worked,
     needs_approval, staff_can_request, attendance_kind, sort_order, reason_required, reason_prompt)
  values
    (p_org, 'compassionate', 'Compassionate leave', 'paid', false, true, true, true, null, 10, false, null),
    (p_org, 'absence', 'Explained absence', 'unpaid', false, false, false, false, 'unplanned', 20, true,
     'Say why they were absent. Do not include health details.'),
    (p_org, 'holiday', 'Holiday leave', 'paid', true, true, true, true, null, 30, false, null),
    (p_org, 'bank_holiday', 'Bank holiday', 'paid', true, true, true, true, null, 35, false, null),
    (p_org, 'maternity', 'Maternity leave', 'statutory', false, false, true, true, null, 40, false, null),
    (p_org, 'paternity', 'Paternity leave', 'statutory', false, false, true, true, null, 50, false, null),
    (p_org, 'sick', 'Statutory sick leave', 'statutory', false, false, false, false, null, 60, false, null),
    (p_org, 'toil', 'TOIL (lieu day)', 'paid', false, true, true, true, null, 70, true,
     'Say what it relates to, for example Christmas Day.'),
    (p_org, 'no_show', 'No-show', 'unpaid', false, false, false, false, 'no_show', 80, false, null),
    (p_org, 'unauthorised', 'Unauthorised absence', 'unpaid', false, false, false, false, 'unplanned', 85, false, null),
    (p_org, 'unpaid', 'Unpaid leave', 'unpaid', false, false, true, true, null, 90, true,
     'Give the reason for the unpaid leave.')
  on conflict (organisation_id, system_key) do nothing;
$$;
revoke all on function private.seed_leave_types(uuid) from public;

-- Brings one business's absence defaults in line: untouched defaults only, nothing removed.
create or replace function private.apply_absence_type_defaults(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.leave_types
  set name = 'No-show'
  where organisation_id = p_org and system_key = 'no_show' and name = 'Unpaid absence / no-show';
  -- Only the new type: a default a business deleted itself is not brought back.
  insert into public.leave_types
    (organisation_id, system_key, name, pay_type, uses_allowance, counts_as_worked,
     needs_approval, staff_can_request, attendance_kind, sort_order, reason_required, reason_prompt)
  values (p_org, 'unauthorised', 'Unauthorised absence', 'unpaid', false, false, false, false, 'unplanned', 85,
          false, null)
  on conflict (organisation_id, system_key) do nothing;
end;
$$;
revoke all on function private.apply_absence_type_defaults(uuid) from public, anon, authenticated;

select private.apply_absence_type_defaults(o.id) from public.organisations o;
