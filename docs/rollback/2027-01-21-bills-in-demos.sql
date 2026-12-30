-- Undoes 20270121010010_bills_in_demos.sql. Run it before the other rollbacks of this release.
drop policy if exists "Nothing is uploaded to the shared demo's bills" on storage.objects;
do $$
declare t text;
begin
  foreach t in array array['fin_bill_limits', 'fin_bill_lines', 'fin_bill_links', 'fin_bill_photos', 'fin_bill_settings', 'fin_bill_steps', 'fin_credits_asked'] loop
    execute format('drop trigger if exists aa_shared_demo on private.%I', t);
  end loop;
  execute replace(pg_get_functiondef('private.finance_attention(uuid)'::regprocedure), 'private.two_step_ok(p_org)', 'private.session_is_aal2()');
end $$;
