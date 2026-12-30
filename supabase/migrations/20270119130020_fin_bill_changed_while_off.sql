-- Taventra Hub · Bills, after the review (2/4): an approval counts only for the bill as it was approved.
--
-- While approval is off, or its start was moved to a later day, a change of an approved bill left it "approved", with the new amount. When
-- approval was turned on again it could be paid as approved. It now loses its approval, and the change is in its history.
-- Test: supabase/tests/fin_bill_review_access_test.sql, V3. Rollback: docs/rollback/2027-01-19-fin-bill-changed-while-off.sql
do $mig$
declare d text; o constant text := '  if s.approve_from is null or s.approve_from > private.org_today(b.organisation_id) then return; end if;';
begin
  d := pg_get_functiondef('private.fin_ask_approval(uuid)'::regprocedure);
  if position(o in d) = 0 then raise exception 'fin_ask_approval is not the expected version; nothing changed.'; end if;
  execute replace(d, o, $q$  if s.approve_from is null or s.approve_from > private.org_today(b.organisation_id) then
    if b.approval = 'approved' then
      update private.fin_bills q set approval = 'not_needed', approved_alone = false where q.id = b.id;
      perform private.fin_bill_step(b, 'changed', (select auth.uid()));
    end if;
    return;
  end if;$q$);
end
$mig$;
