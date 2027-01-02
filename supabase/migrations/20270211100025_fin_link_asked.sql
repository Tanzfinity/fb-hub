-- Taventra Hub · Finance Part 5: a cost in the budget is not asked for where the accounts of a split answer for the business.
--
-- Once a company's accounts are used property by property, what is not split is the business's own month: its bills, its monthly costs and "Nothing was spent"
-- don't count beside it, and the database refuses them. The Finance overview still asked for each budgeted cost of the business, with an answer that was always
-- refused. Now it is as with the accounts of the whole business. Costs that the business holds for its properties, and those of a property, are asked for as before.
-- Rollback: docs/rollback/2027-02-11-fin-link-asked.sql
do $p$
declare s text := pg_get_functiondef('public.fin_unentered(uuid,uuid,date,date)'::regprocedure);
  a constant text := E'    where (k.section <> ''wages'' or v_pay)\n'; b constant text := E'    where (k.section <> ''wages'' or v_pay)\n      and (b.anywhere or b.location_id is not null or not private.fin_accounts_are_part(p_org, null, b.month))\n';
begin
  if (length(s) - length(replace(s, a, ''))) <> length(a) then raise exception 'public.fin_unentered has changed: read it again.'; end if;
  execute replace(s, a, b);
end $p$;
