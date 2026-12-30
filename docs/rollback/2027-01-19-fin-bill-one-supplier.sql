-- Undoes 20270119130010_fin_bill_one_supplier.sql. Run it before 2027-01-19-fin-bill-approval.sql.
drop trigger fin_bills_approval_supplier on private.fin_bills;
create or replace function private.fin_bill_together(b private.fin_bills)
returns table (id uuid, pence bigint)
language sql stable security definer set search_path = '' as $$
  select x.id, x.net_pence + x.vat_pence from private.fin_bills x
  where x.organisation_id = b.organisation_id and x.voided_at is null and x.is_credit = b.is_credit and x.location_id is not distinct from b.location_id
    and (x.bill_date = b.bill_date
         or x.created_at >= ((b.created_at at time zone 'Europe/London')::date)::timestamp at time zone 'Europe/London'
            and x.created_at < ((b.created_at at time zone 'Europe/London')::date + 1)::timestamp at time zone 'Europe/London')
    and private.fin_same_words(x.supplier_name) = private.fin_same_words(b.supplier_name);
$$;
drop index private.fin_bills_supplier_key_idx;
drop function private.fin_supplier_key(text);
delete from supabase_migrations.schema_migrations where version = '20270119130010';
