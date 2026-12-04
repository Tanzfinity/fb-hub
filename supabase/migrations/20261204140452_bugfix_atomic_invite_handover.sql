-- Bug scan, second round (04/12/2026).
-- 4. Re-invite atomically ------------------------------------------------------------
-- Inviting the same email again revoked the open invitation before inserting the
-- new one in a separate request; if the insert failed, the working link was gone.
create or replace function public.create_invitation(
  p_org uuid, p_email text, p_role uuid, p_location uuid, p_token_hash text
) returns uuid
language plpgsql
set search_path = ''
as $$
declare v_id uuid;
begin
  -- Runs as the caller: the invitations policies and triggers apply to both steps.
  update public.invitations set revoked_at = now()
  where organisation_id = p_org and email = p_email::extensions.citext
    and accepted_at is null and revoked_at is null;
  insert into public.invitations (organisation_id, email, role_id, location_id, token_hash)
  values (p_org, p_email, p_role, p_location, p_token_hash)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.create_invitation(uuid, text, uuid, uuid, text) from public, anon;
grant execute on function public.create_invitation(uuid, text, uuid, uuid, text) to authenticated;

-- 5. Save a handover and its items together --------------------------------------------
create or replace function public.create_handover(
  p_org uuid, p_location uuid, p_department uuid, p_shift_label text, p_notes text, p_items jsonb
) returns uuid
language plpgsql
set search_path = ''
as $$
declare v_id uuid;
begin
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_items, '[]'::jsonb)) > 50 then
    raise exception 'Too many items.' using errcode = '22023';
  end if;
  -- Runs as the caller: RLS, grants and triggers apply as for direct inserts.
  insert into public.handovers (organisation_id, location_id, department_id, shift_label, notes)
  values (p_org, p_location, p_department, p_shift_label, p_notes)
  returning id into v_id;
  insert into public.handover_items (organisation_id, handover_id, kind, severity, body)
  select p_org, v_id, i ->> 'kind', i ->> 'severity', i ->> 'body'
  from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) i;
  return v_id;
end;
$$;
revoke all on function public.create_handover(uuid, uuid, uuid, text, text, jsonb) from public, anon;
grant execute on function public.create_handover(uuid, uuid, uuid, text, text, jsonb) to authenticated;

