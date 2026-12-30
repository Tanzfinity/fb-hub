-- Taventra Hub · Bills, after the review (4/4): changing or voiding a bill that somebody can't see says that it was not found, like every
-- other function about a bill. Before, the answer told that there is one, and that it is for wages.
-- Test: supabase/tests/fin_bill_review_access_test.sql, V5. Rollback: docs/rollback/2027-01-19-fin-bill-one-answer.sql
do $mig$
declare f text; d text; v text;
begin
  foreach f in array array['public.fin_save_bill(uuid,jsonb)', 'public.fin_void_bill(uuid,uuid,text)'] loop
    d := pg_get_functiondef(f::regprocedure);
    v := replace(d, 'if o.id is null then raise exception ''That bill was not found.''', 'if not private.fin_sees_bill(o) then raise exception ''That bill was not found.''');
    if v = d then raise exception '% is not the expected version; nothing changed.', f; end if;
    execute v;
  end loop;
end
$mig$;
