-- Undoes 20270119130030_fin_bill_pay_hidden.sql.
do $r$
declare f record; d text; v text;
begin
  for f in select * from (values
    ('public.fin_bill(uuid,uuid)', $n$'together_pence', (select sum(t.pence) from private.fin_bill_together(b) t join private.fin_bills x on x.id = t.id where private.fin_sees_bill(x)),
          'together', (select count(*) from private.fin_bill_together(b) t join private.fin_bills x on x.id = t.id where private.fin_sees_bill(x)),$n$,
      $o$'together_pence', a.pence, 'together', a.together,$o$),
    ('public.fin_void_bill(uuid,uuid,text)', ', for_pay = coalesce(private.fin_line_figure(o.line) = ''wages'', false)', ''),
    ('public.fin_bill_photos(uuid,uuid)', ' and (not p.for_pay or private.fin_sees_pay(p_org))', ''),
    ('private.require_fin_photo(uuid,uuid)', ' or p.for_pay and not coalesce(private.fin_sees_pay(p_org), false)', ''),
    ('private.rls_can_see_bill_file(text)', ' and (not p.for_pay or private.fin_sees_pay(v_org))', '')
  ) q(name, was, becomes) loop
    d := pg_get_functiondef(f.name::regprocedure);
    v := replace(d, f.was, f.becomes);
    if v = d then raise exception '% is not the expected version; nothing changed.', f.name; end if;
    execute v;
  end loop;
end $r$;
alter table private.fin_bill_photos drop column for_pay;
delete from supabase_migrations.schema_migrations where version = '20270119130030';
