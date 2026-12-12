-- Owner, 12/12/2026: the Oakmere showcase "Front of house" department is blue, as on the
-- FINAL-rota board (it was green). Changes the showcase builder (so a rebuild keeps blue) and
-- the existing showcase row. Other demo businesses and real businesses are not touched.
do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_new text := replace(v_def, $q$('BF', 'B', 'Front of house', 'foh', 'green')$q$,
                                $q$('BF', 'B', 'Front of house', 'foh', 'blue')$q$);
begin
  if v_new = v_def then
    raise exception 'showcase builder: Front of house colour text not found';
  end if;
  execute v_new;
end
$$;

update public.departments d
   set colour = 'blue'
 where d.name = 'Front of house'
   and d.kind = 'foh'
   and d.colour = 'green'
   and d.organisation_id in (select sd.organisation_id from private.showcase_demo sd);
