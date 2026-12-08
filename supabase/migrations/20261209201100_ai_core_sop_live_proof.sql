-- Taventra Hub · AI Core third review fix (R3): live SOP answers need the server proof too.
--
-- Before: the assistant's live SOP answers never called ai_run_begin(), so deleting the stored
-- proof hash (the documented way to stop every live call at once) did not stop them.
--
-- Now: public.ai_live_proof_ok(org, proof) answers whether the server's proof matches the
-- stored hash, for someone who may use the assistant in that business. The server calls it
-- before a live SOP answer and answers in practice mode when it is false. With no hash stored
-- it is false for every proof (fail closed). It reveals nothing ai_run_begin() does not.

create or replace function public.ai_live_proof_ok(p_organisation_id uuid, p_server_proof text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
     or not private.module_member(p_organisation_id, 'assistant')
     or not (private.has_permission(p_organisation_id, 'assistant.ask')
             or private.has_permission(p_organisation_id, 'assistant.copilot')
             or private.has_permission(p_organisation_id, 'assistant.manage')) then
    raise exception 'You do not have permission to use the assistant.' using errcode = '42501';
  end if;
  return private.ai_server_proof_ok(p_server_proof);
end;
$$;

revoke all on function public.ai_live_proof_ok(uuid, text) from public, anon;
grant execute on function public.ai_live_proof_ok(uuid, text) to authenticated;
