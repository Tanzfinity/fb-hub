-- Taventra Hub · Bills, after the review (3/4): a bill that is pay stays with the people who may see pay.
--
--  * fin_bill(): "2 bills of this supplier from the same day come to ..." counts only bills that this person can see. The limit itself still
--    counts all of them.
--  * The photo of a voided wages bill went back to the list of everybody who types in bills. It goes back only for people who may see pay.
-- Test: supabase/tests/fin_bill_review_access_test.sql, V4. Rollback: docs/rollback/2027-01-19-fin-bill-pay-hidden.sql
alter table private.fin_bill_photos add column for_pay boolean not null default false;   -- it was on a wages bill that was voided

do $mig$
declare
  f record; d text; v text;
begin
  for f in select * from (values
    ('public.fin_bill(uuid,uuid)', $o$'together_pence', a.pence, 'together', a.together,$o$,
      $n$'together_pence', (select sum(t.pence) from private.fin_bill_together(b) t join private.fin_bills x on x.id = t.id where private.fin_sees_bill(x)),
          'together', (select count(*) from private.fin_bill_together(b) t join private.fin_bills x on x.id = t.id where private.fin_sees_bill(x)),$n$),
    ('public.fin_void_bill(uuid,uuid,text)', 'set status = ''waiting'', bill_id = null, location_id = o.location_id',
      'set status = ''waiting'', bill_id = null, location_id = o.location_id, for_pay = coalesce(private.fin_line_figure(o.line) = ''wages'', false)'),
    ('public.fin_bill_photos(uuid,uuid)', '          where p.organisation_id = p_org and (p.status', '          where p.organisation_id = p_org and (not p.for_pay or private.fin_sees_pay(p_org)) and (p.status'),
    ('private.require_fin_photo(uuid,uuid)', '  if p.id is null or not coalesce(', '  if p.id is null or p.for_pay and not coalesce(private.fin_sees_pay(p_org), false) or not coalesce('),
    ('private.rls_can_see_bill_file(text)', '  return coalesce(private.fin_can(v_org, ''finance.bills'') and case', '  return coalesce(private.fin_can(v_org, ''finance.bills'') and (not p.for_pay or private.fin_sees_pay(v_org)) and case')
  ) q(name, was, becomes) loop
    d := pg_get_functiondef(f.name::regprocedure);
    v := replace(d, f.was, f.becomes);
    if v = d then raise exception '% is not the expected version; nothing changed.', f.name; end if;
    execute v;
  end loop;
end
$mig$;
