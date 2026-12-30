-- Undoes 20270119130040_fin_bill_one_answer.sql.
do $r$
declare f text; d text; v text;
begin
  foreach f in array array['public.fin_save_bill(uuid,jsonb)', 'public.fin_void_bill(uuid,uuid,text)'] loop
    d := pg_get_functiondef(f::regprocedure);
    v := replace(d, 'if not private.fin_sees_bill(o) then raise exception ''That bill was not found.''', 'if o.id is null then raise exception ''That bill was not found.''');
    if v = d then raise exception '% is not the expected version; nothing changed.', f; end if;
    execute v;
  end loop;
end $r$;
delete from supabase_migrations.schema_migrations where version = '20270119130040';
