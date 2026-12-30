-- Taventra Hub · Bills, after the review (1/4): one supplier is one supplier for the limit, however it is written.
--
--  * "Smith & Sons Ltd", "Smith and Sons Ltd." and "SMITH & SONS LIMITED" count together, and so do bills of one supplier of the list
--    with different names typed on them. Before, a full stop was enough to split a bill under a limit.
--  * An approved bill that is moved to another supplier of the list asks for approval again, also when the name on it stays.
-- Only for the limit: the search for the same bill keeps private.fin_same_words(), because there a wrong match would refuse a bill.
-- Test: supabase/tests/fin_bill_review_access_test.sql, V1 and V2. Rollback: docs/rollback/2027-01-19-fin-bill-one-supplier.sql

create function private.fin_supplier_key(p_name text)
returns text
language sql immutable set search_path = '' as $$
  select coalesce(nullif(regexp_replace(regexp_replace(regexp_replace(replace(lower(p_name), '&', ' and '), '[[:punct:]]', ' ', 'g'), '\s(ltd|limited|plc|llp)\s*$', ''), '\s', '', 'g'), ''),
                  private.fin_same_words(p_name));
$$;
revoke all on function private.fin_supplier_key(text) from public, anon, authenticated, service_role;

create index fin_bills_supplier_key_idx on private.fin_bills (organisation_id, private.fin_supplier_key(supplier_name)) where voided_at is null;

create or replace function private.fin_bill_together(b private.fin_bills)
returns table (id uuid, pence bigint)
language sql stable security definer set search_path = '' as $$
  select x.id, x.net_pence + x.vat_pence from private.fin_bills x
  where x.organisation_id = b.organisation_id and x.voided_at is null and x.is_credit = b.is_credit and x.location_id is not distinct from b.location_id
    and (x.bill_date = b.bill_date
         or x.created_at >= ((b.created_at at time zone 'Europe/London')::date)::timestamp at time zone 'Europe/London'
            and x.created_at < ((b.created_at at time zone 'Europe/London')::date + 1)::timestamp at time zone 'Europe/London')
    and (x.supplier_id = b.supplier_id or private.fin_supplier_key(x.supplier_name) = private.fin_supplier_key(b.supplier_name));
$$;

create trigger fin_bills_approval_supplier after update of supplier_id on private.fin_bills for each row
  when (new.voided_at is null and new.supplier_name is not distinct from old.supplier_name and old.supplier_id is not null and new.supplier_id is not null and new.supplier_id <> old.supplier_id)
  execute function private.tg_fin_ask_approval();
