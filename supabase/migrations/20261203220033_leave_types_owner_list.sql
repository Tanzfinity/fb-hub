-- Taventra Hub · Leave types: the owner's list (03/12/2026)
--
-- The default types of leave now follow the owner's own list: Compassionate
-- leave, Explained absence, Holiday leave, Maternity leave, Paternity leave,
-- Statutory sick leave, TOIL (lieu day), Unpaid absence / no-show and Unpaid
-- leave (plus Bank holiday, which the bank holiday tools use).
--
-- Statutory sick leave: the owner decided on 03/12/2026 to record THAT someone
-- was off sick (so payroll can pay SSP), never why, and with no documents such
-- as fit notes. This is still health data under UK GDPR, so a DPIA and an
-- Article 9 policy are needed before real customer data (COMPLIANCE_CHECKLIST
-- 1.8 and 5.1). The type collects no reason.
--
-- Some types ask for a reason (for example what a lieu day relates to). The
-- prompt is shown in the leave window, and the reason is required.
--
-- Existing businesses: default types still under their old default name are
-- renamed and set up the same way; "Family leave" and "Other leave" are
-- archived (not deleted, so past leave keeps its type); new types are added.
-- Types a business renamed or created itself are left alone.

alter table public.leave_types drop constraint leave_types_system_key_check;
alter table public.leave_types add constraint leave_types_system_key_check
  check (system_key is null or system_key in
    ('holiday', 'bank_holiday', 'toil', 'compassionate', 'family', 'unpaid', 'other', 'absence', 'no_show',
     'maternity', 'paternity', 'sick'));

alter table public.leave_types
  add column reason_required boolean not null default false,
  add column reason_prompt text check (reason_prompt is null or char_length(reason_prompt) between 1 and 120);
comment on column public.leave_types.reason_required is 'Leave of this type must give a reason (never health details).';
comment on column public.leave_types.reason_prompt is 'What to write as the reason, shown in the leave window.';
grant insert (reason_required, reason_prompt), update (reason_required, reason_prompt)
  on public.leave_types to authenticated;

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
    (p_org, 'no_show', 'Unpaid absence / no-show', 'unpaid', false, false, false, false, 'no_show', 80, false, null),
    (p_org, 'unpaid', 'Unpaid leave', 'unpaid', false, false, true, true, null, 90, true,
     'Give the reason for the unpaid leave.')
  on conflict (organisation_id, system_key) do nothing;
$$;
revoke all on function private.seed_leave_types(uuid) from public;

-- Existing businesses: bring untouched defaults in line, then add the new ones.
update public.leave_types t set
  name = v.new_name,
  sort_order = v.sort_order,
  reason_required = v.reason_required,
  reason_prompt = v.reason_prompt
from (values
  ('compassionate', 'Compassionate leave', 'Compassionate leave', 10, false, null::text),
  ('absence', 'Unplanned absence', 'Explained absence', 20, true, 'Say why they were absent. Do not include health details.'),
  ('holiday', 'Holiday', 'Holiday leave', 30, false, null),
  ('bank_holiday', 'Bank holiday', 'Bank holiday', 35, false, null),
  ('toil', 'Time off in lieu', 'TOIL (lieu day)', 70, true, 'Say what it relates to, for example Christmas Day.'),
  ('no_show', 'No-show', 'Unpaid absence / no-show', 80, false, null),
  ('unpaid', 'Unpaid leave', 'Unpaid leave', 90, true, 'Give the reason for the unpaid leave.')
) as v(system_key, old_name, new_name, sort_order, reason_required, reason_prompt)
where t.system_key = v.system_key and t.name = v.old_name;

update public.leave_types
set archived_at = now()
where archived_at is null
  and ((system_key = 'family' and name = 'Family leave (statutory pay)')
       or (system_key = 'other' and name = 'Other leave'));

select private.seed_leave_types(o.id) from public.organisations o;
