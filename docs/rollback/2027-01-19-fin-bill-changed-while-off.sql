-- Undoes 20270119130020_fin_bill_changed_while_off.sql.
do $r$
declare d text; v text;
begin
  d := pg_get_functiondef('private.fin_ask_approval(uuid)'::regprocedure);
  v := replace(d, $q$then
    if b.approval = 'approved' then
      update private.fin_bills q set approval = 'not_needed', approved_alone = false where q.id = b.id;
      perform private.fin_bill_step(b, 'changed', (select auth.uid()));
    end if;
    return;
  end if;$q$, 'then return; end if;');
  if v = d then raise exception 'fin_ask_approval is not the expected version; nothing changed.'; end if;
  execute v;
end $r$;
delete from supabase_migrations.schema_migrations where version = '20270119130020';
