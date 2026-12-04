-- Bug scan, second round (04/12/2026).
-- 6. Procedures: a draft's title and category no longer change the live procedure --------
alter table public.sop_versions
  add column draft_title text check (draft_title is null or char_length(btrim(draft_title)) between 1 and 200),
  add column draft_category_id uuid references public.sop_categories (id) on delete set null;
comment on column public.sop_versions.draft_title is
  'Title proposed by this draft of an already published procedure; copied to the document when approved.';
grant update (draft_title, draft_category_id) on public.sop_versions to authenticated;

create or replace function public.sop_transition(p_version_id uuid, p_action text, p_comment text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.sop_versions;
  v_title text;
  v_user uuid;
  v_member record;
begin
  select * into v from public.sop_versions where id = p_version_id for update;
  if not found or not private.module_member(v.organisation_id, 'sop_library') then
    raise exception 'Procedure not found.' using errcode = 'P0001';
  end if;
  select coalesce(v.draft_title, title) into v_title from public.sop_documents where id = v.document_id;

  if p_action = 'submit' then
    if not private.has_permission(v.organisation_id, 'sops.edit') then
      raise exception 'You don''t have permission to submit procedures.' using errcode = '42501';
    end if;
    if v.status not in ('draft', 'rejected') then
      raise exception 'Only drafts can be submitted for review.' using errcode = 'P0001';
    end if;
    if char_length(btrim(v.body)) < 10 then
      raise exception 'Write the procedure before submitting it.' using errcode = 'P0001';
    end if;
    update public.sop_versions
      set status = 'in_review', submitted_by = (select auth.uid()), submitted_at = now(),
          decided_by = null, decided_at = null, decision_comment = null
      where id = v.id;
    for v_user in select * from private.members_with_permission(v.organisation_id, 'sops.approve') loop
      perform private.notify(v.organisation_id, v_user, 'sop.review_requested',
        'Procedure awaiting approval: ' || v_title, coalesce(v.change_summary, ''), '/sops/' || v.document_id);
    end loop;

  elsif p_action in ('approve', 'reject') then
    if not private.has_permission(v.organisation_id, 'sops.approve') then
      raise exception 'You don''t have permission to approve procedures.' using errcode = '42501';
    end if;
    if v.status <> 'in_review' then
      raise exception 'Only procedures in review can be approved or rejected.' using errcode = 'P0001';
    end if;

    if p_action = 'reject' then
      if nullif(btrim(p_comment), '') is null then
        raise exception 'Explain what needs to change.' using errcode = 'P0001';
      end if;
      update public.sop_versions
        set status = 'rejected', decided_by = (select auth.uid()), decided_at = now(),
            decision_comment = left(btrim(p_comment), 1000)
        where id = v.id;
      perform private.notify(v.organisation_id, v.submitted_by, 'sop.rejected',
        'Changes requested: ' || v_title, btrim(p_comment), '/sops/' || v.document_id);
    else
      update public.sop_versions set status = 'superseded'
        where document_id = v.document_id and status = 'published';
      update public.sop_versions
        set status = 'published', decided_by = (select auth.uid()), decided_at = now(),
            decision_comment = nullif(left(btrim(coalesce(p_comment, '')), 1000), ''), published_at = now()
        where id = v.id;
      update public.sop_documents
        set current_version_id = v.id,
            title = coalesce(v.draft_title, title),
            category_id = case when v.draft_title is not null then v.draft_category_id else category_id end
        where id = v.document_id;

      for v_member in
        select m.user_id from public.memberships m
        where m.organisation_id = v.organisation_id and m.status = 'active'
      loop
        if private.sop_ack_required(v.id, v_member.user_id) then
          perform private.notify(v.organisation_id, v_member.user_id, 'sop.published',
            'Please read: ' || v_title,
            coalesce(v.change_summary, 'A procedure you follow has been updated.'), '/sops/' || v.document_id);
        end if;
      end loop;
    end if;
  else
    raise exception 'Unknown action.' using errcode = 'P0001';
  end if;

  return (select status from public.sop_versions where id = v.id);
end;
$$;
revoke all on function public.sop_transition(uuid, text, text) from public, anon;
grant execute on function public.sop_transition(uuid, text, text) to authenticated;

