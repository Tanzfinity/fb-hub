-- Taventra Hub · Lost property is in the change record of its own business (review of the demos, 30/12/2026).
-- The trigger was made without the name of the column, so its entries belonged to no business: nobody could read them there, and they
-- stayed when a business was deleted. Entries of items that are still there get their business.
-- Roll back: docs/rollback/2027-01-20-demos-review.sql. Test: supabase/tests/demos_review_test.sql

create or replace trigger hk_lost_items_audit after insert or delete or update on public.hk_lost_items
for each row execute function private.audit_row_change('organisation_id');

update public.audit_logs a set organisation_id = i.organisation_id
from public.hk_lost_items i where a.organisation_id is null and a.entity_type = 'hk_lost_items' and a.entity_id = i.id;
