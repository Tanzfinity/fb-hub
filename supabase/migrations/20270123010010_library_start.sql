-- My work of a business that is starting listed the whole regulations Library (77 decisions) before anybody had opened it.
--
--   * Until the business has decided about one regulation, My work lists only those verified since it joined, and those that
--     somebody has already given to a person or put off.
--   * From its first decision, every regulation still to decide is listed, as before.
--   * The Library, its counts and the number on its button don't change.
-- private.action_items_for is patched from the version in the database.
-- Test: supabase/tests/reg_start_test.sql
do $p$
declare s text; v text;
begin
  s := pg_get_functiondef('private.action_items_for(uuid,text[])'::regprocedure);
  v := replace(s, '      and not exists (select 1 from public.reg_assessments a
                      where a.organisation_id = p_organisation_id and a.item_id = i.id));',
'      and not exists (select 1 from public.reg_assessments a
                      where a.organisation_id = p_organisation_id and a.item_id = i.id)
      -- a business that has not started on the Library: only what is new since it joined
      and (exists (select 1 from public.reg_assessments a where a.organisation_id = p_organisation_id)
           or exists (select 1 from public.action_item_states t   -- somebody has already given it to a person or put it off
                      where t.organisation_id = p_organisation_id and t.kind = ''reg_assessment'' and t.ref_id = i.id)
           or coalesce((select max(vf.created_at) from public.reg_verifications vf
                        join public.reg_item_versions iv on iv.id = vf.version_id
                        where iv.item_id = i.id and vf.decision = ''verified''), ''infinity'')
              >= (select o.created_at from public.organisations o where o.id = p_organisation_id)));');
  if v = s then raise exception 'action_items_for has changed: read it again.'; end if;
  execute v;
end $p$;
