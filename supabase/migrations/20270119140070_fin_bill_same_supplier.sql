-- Taventra Hub · Finance Part 4, money review 7: the same bill twice, also when the supplier got another name in between, or when a number was
-- pasted with a space that doesn't break (from a PDF or a spreadsheet).
-- Test: supabase/tests/fin_bill_money_test.sql

create or replace function private.fin_same_words(p_text text)
returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(lower(p_text), '[\s\u00a0\u2000-\u200d\u202f\u2060\u3000\ufeff]', '', 'g');
$$;
-- it is worked out with that function
reindex index private.fin_bills_same_supplier_idx;

do $mig$
declare d text; o text;
begin
  d := pg_get_functiondef('public.fin_save_bill(uuid,jsonb)'::regprocedure);
  o := 'and private.fin_same_words(b.supplier_name) = private.fin_same_words(n.supplier_name)';
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 2 then raise exception 'fin_save_bill is not the expected version; nothing changed.'; end if;
  execute replace(d, o, 'and (b.supplier_id = n.supplier_id or private.fin_same_words(b.supplier_name) = private.fin_same_words(n.supplier_name))');
end
$mig$;
