-- Taventra Hub · Procedure drafts: one save, refused when the page is out of date (code audit M6).
-- The app wrote the document, then the draft, then sent it for review, each on its own, and the last save won.
-- p_seen is the draft's updated_at as the page showed it. Runs as the caller, so the access rules and the triggers of
-- both tables decide as before.
create function public.sop_save_draft(p_org uuid, p_version uuid, p_seen timestamptz, p_title text, p_category uuid,
  p_body text, p_change_summary text, p_requires_acknowledgement boolean, p_target_roles uuid[], p_target_locations uuid[],
  p_submit boolean default false)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v record;
  v_live boolean;
begin
  select s.id, s.document_id, s.status, s.updated_at into v from public.sop_versions s
  where s.id = p_version and s.organisation_id = p_org for update;
  if not found then
    raise exception 'Procedure not found.' using errcode = 'P0001';
  end if;
  -- Sent for review in another tab, for example: nothing may be written.
  if v.status not in ('draft', 'rejected') then
    raise exception 'Only drafts can be edited. Start a new version instead.' using errcode = 'P0001';
  end if;
  if p_seen is distinct from v.updated_at then
    raise exception '%', private.stale_save_text(p_org, 'sop_versions', case when p_seen is not null then v.id end)
      using errcode = 'P0001';
  end if;

  -- Never published yet: the document itself carries the title. Once a version is live, a new title waits on the
  -- draft and is applied when it is approved.
  select d.current_version_id is not null into v_live from public.sop_documents d
  where d.id = v.document_id and d.organisation_id = p_org;
  if not v_live then
    update public.sop_documents set title = p_title, category_id = p_category
    where id = v.document_id and organisation_id = p_org;
  end if;
  update public.sop_versions set
    draft_title = case when v_live then p_title else draft_title end,
    draft_category_id = case when v_live then p_category else draft_category_id end,
    body = p_body, change_summary = nullif(p_change_summary, ''), requires_acknowledgement = p_requires_acknowledgement,
    target_role_ids = coalesce(p_target_roles, '{}'), target_location_ids = coalesce(p_target_locations, '{}')
  where id = v.id and organisation_id = p_org;
  if not found then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if p_submit then
    perform public.sop_transition(v.id, 'submit');
  end if;
  return v.document_id;
end;
$$;
revoke all on function public.sop_save_draft(uuid, uuid, timestamptz, text, uuid, text, text, boolean, uuid[], uuid[], boolean) from public, anon;
grant execute on function public.sop_save_draft(uuid, uuid, timestamptz, text, uuid, text, text, boolean, uuid[], uuid[], boolean) to authenticated;
