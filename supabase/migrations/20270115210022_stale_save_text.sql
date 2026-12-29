-- Taventra Hub · Who changed a checklist or procedure after a page was opened, for functions that run as the caller.
-- changed_since_text() reads the audit log, so nobody may call it directly. This one answers only for these two
-- records and only for people who may change them. Used by save_checklist_template and sop_save_draft.
create function private.stale_save_text(p_org uuid, p_entity text, p_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_id is null then
    return private.seen_missing_text();
  end if;
  if not private.has_permission(p_org, case p_entity when 'checklist_templates' then 'checklists.manage'
                                                     when 'sop_versions' then 'sops.edit' end) is true then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  return private.changed_since_text(p_org, p_entity, p_id);
end;
$$;
revoke all on function private.stale_save_text(uuid, text, uuid) from public, anon;
grant execute on function private.stale_save_text(uuid, text, uuid) to authenticated;
