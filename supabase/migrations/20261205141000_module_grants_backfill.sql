-- Taventra Hub · Module plans (2/4): grants for what every business uses today.
--
-- Applied before the access rule (3/4), so no business or demo loses a module when grants
-- start to count. One grant per module switched on now:
--   - businesses: manual grants with no end date (the owner tidies them into plans later);
--   - visitor demos: trial grants ending when the demo expires;
--   - the showcase demo (no expiry): trial grants with no end date.
insert into public.subscription_entitlements (organisation_id, kind, module_key, source, valid_from, valid_to, note)
select om.organisation_id, 'module', om.module_key,
       case when o.is_demo then 'trial' else 'manual' end,
       -- an already expired demo still gets a (closed) grant whose end is after its start
       case when o.is_demo and o.demo_expires_at <= now() then o.demo_expires_at - interval '1 second' else now() end,
       case when o.is_demo then o.demo_expires_at end,
       'Granted at launch of plans, 05/12/2026'
from public.organisation_modules om
join public.organisations o on o.id = om.organisation_id
where om.disabled_at is null
  and not exists (
    select 1 from public.subscription_entitlements se
    where se.organisation_id = om.organisation_id and se.kind = 'module' and se.module_key = om.module_key
  );
