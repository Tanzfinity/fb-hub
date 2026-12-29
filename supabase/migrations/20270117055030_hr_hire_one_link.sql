-- Taventra Hub · One open invitation for each person hired (independent review of hiring).
-- "Make a new link" with a corrected email left the link for the wrong address open for its 7 days: whoever has that address could join the
-- business. The new link now ends the earlier one.
-- Test: supabase/tests/hr_hiring_review_test.sql (V6). Rollback: docs/rollback/2027-01-17-hr-hiring.sql drops this function.
do $$
declare
  f constant regprocedure := 'public.hr_hire_finish(uuid, text, jsonb)';
  o constant text := E'if v_inv.id is null then raise exception ''Not found.'' using errcode = ''P0002''; end if;';
  d text := pg_catalog.pg_get_functiondef(f);
begin
  if position(o in d) = 0 then raise exception '% is not the expected version; nothing changed.', f; end if;
  execute replace(d, o, o || E'\n    update public.invitations set revoked_at = now() where id = a.invitation_id and id <> v_inv.id and accepted_at is null and revoked_at is null;');
end;
$$;
