-- Taventra Hub · An old batch without lines (independent review of 20270117080300).
--
--  * Somebody limited to some properties sees a batch only when they cover everybody in it. Its lines are deleted after 12 months, or with
--    the person: then nobody was left whom they didn't cover, and another property's batches appeared, with their days and numbers.
--  * Now such a person needs the property of the batch as well, or at least one line. A batch of the whole business without lines is for
--    people who look after every property.
-- Test: supabase/tests/hr_last_review_test.sql (C4). Rollback: docs/rollback/2027-01-17-hr-connections.sql.
create or replace function private.hr_partner_batch_seen(b private.hr_partner_batches)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(b.is_practice and (b.location_id is null or private.can_access_location(b.organisation_id, b.location_id))
    or case b.source_kind when 'vacancy' then exists (select 1 from private.hr_vacancies v where v.id = b.source_id and private.hr_place_ok(b.organisation_id, 'hr.hire', v.location_id, v.department_id))
         else private.hr_can(b.organisation_id, case b.source_kind when 'pay_run' then 'pay.manage' else 'hr.view' end)
              and (private.has_permission(b.organisation_id, 'locations.access_all')
                   or case when b.location_id is not null then private.can_access_location(b.organisation_id, b.location_id)
                           else exists (select 1 from private.hr_partner_outbox o where o.batch_id = b.id) end
                      and not exists (select 1 from private.hr_partner_outbox o where o.batch_id = b.id
                                  and o.membership_id not in (select private.rls_hr_people(case b.source_kind when 'pay_run' then 'pay.manage' else 'hr.view' end)))) end, false);
$$;
