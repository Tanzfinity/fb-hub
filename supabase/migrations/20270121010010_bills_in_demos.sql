-- Taventra Hub · Bills follow the rules for demos (joining Finance part 4 with the owner's decisions of 30/12/2026).
-- The waiting bills in My work ask private.two_step_ok(), like everything else, so they show in a demo without two-step sign-in.
-- The shared example's bills are read-only, like the rest of its finance, and no photo of a bill can be uploaded to it.
-- Roll back: docs/rollback/2027-01-21-bills-in-demos.sql

do $$
declare v text := pg_get_functiondef('private.finance_attention(uuid)'::regprocedure); n text;
begin
  n := replace(v, 'private.session_is_aal2()', 'private.two_step_ok(p_org)');
  if n = v then raise exception 'finance_attention has changed: look at it again'; end if;
  execute n;
end $$;

do $$
declare t text;
begin
  foreach t in array array['fin_bill_limits', 'fin_bill_lines', 'fin_bill_links', 'fin_bill_photos', 'fin_bill_settings', 'fin_bill_steps', 'fin_credits_asked'] loop
    execute format('create trigger aa_shared_demo before insert or update or delete on private.%I for each row execute function private.shared_demo_read_only()', t);
  end loop;
end $$;

create policy "Nothing is uploaded to the shared demo's bills" on storage.objects as restrictive for insert to authenticated
with check (bucket_id <> 'bill-files' or split_part(name, '/', 1) is distinct from (select private.shared_demo())::text);
