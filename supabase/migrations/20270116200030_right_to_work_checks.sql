-- Taventra Hub · right-to-work checks: when, how and by whom (owner, 29/12/2026).
-- [V] https://www.gov.uk/government/publications/right-to-work-checklist/employers-right-to-work-checklist-accessible-version
--     (read 29/12/2026): three kinds of check (documents seen in the holder's presence, the Home Office online
--     check with a share code, a registered digital verification provider), and the date must be recorded.
--     Who checked is our own addition, not a legal rule.
-- New right-to-work documents need all three. Older ones have none and the screens say "Not recorded":
-- nothing is guessed. This records a check; it never says that a person may work.
-- checked_by is a user id, kept like uploaded_by. Same access as before (hr_can_person: hr.view, two-step
-- sign-in and only people at the caller's properties, 20270115200090).
-- hr_add_document gets three parameters with defaults, so it is dropped and made again with its grants.
-- Previous versions: 20270115200090_hr_records_property_limits. Test: supabase/tests/hr_documents_overview_test.sql.
alter table private.staff_documents
  add column checked_on date check (checked_on is null or checked_on between date '2000-01-01' and date '2100-12-31'),
  add column check_method text check (check_method in ('original', 'online', 'provider')),
  add column checked_by uuid,
  add constraint staff_documents_check_whole check (
    num_nonnulls(checked_on, check_method, checked_by) = 0
    or (kind = 'right_to_work' and num_nonnulls(checked_on, check_method, checked_by) = 3));
comment on column private.staff_documents.checked_on is 'Right to work: the day the check was made. Null on documents added before 29/12/2026.';

drop function public.hr_add_document(uuid, text, text, text, date);
CREATE FUNCTION public.hr_add_document(p_membership uuid, p_kind text, p_title text, p_path text, p_check_again_on date,
  p_checked_on date default null, p_check_method text default null, p_checked_by uuid default null)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid;
  v_id uuid;
  v_title text := btrim(coalesce(p_title, ''));
  v_ext text;
  v_checked_by uuid;
begin
  select organisation_id into v_org from public.memberships where id = p_membership and deleted_at is null;
  -- Another business's person gets the same answer as nobody (same_answer_test).
  if v_org is null or not private.is_org_member(v_org) then
    raise exception 'Person not found.' using errcode = 'P0002';
  end if;
  if not private.hr_can_person(p_membership, 'hr.view') then
    raise exception 'You cannot add documents for this person.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('right_to_work', 'contract', 'other') then
    raise exception 'invalid_kind' using errcode = 'P0001';
  end if;
  if char_length(v_title) not between 2 and 120 then
    raise exception 'Give the document a title (2 to 120 characters).' using errcode = 'P0001';
  end if;
  if p_kind = 'right_to_work' then
    -- Who checked is a member of this business, by membership (someone who has since left may have checked).
    select m.user_id into v_checked_by from public.memberships m
    where m.id = p_checked_by and m.organisation_id = v_org and m.deleted_at is null;
    if p_checked_on is null or p_checked_on < date '2000-01-01' or p_checked_on > private.org_today(v_org)
       or p_check_method is null or p_check_method not in ('original', 'online', 'provider') or v_checked_by is null then
      raise exception 'For a right-to-work document, record the date of the check, how it was done and who checked.' using errcode = 'P0001';
    end if;
  elsif num_nonnulls(p_checked_on, p_check_method, p_checked_by) > 0 then
    raise exception 'Only a right-to-work document has a check.' using errcode = 'P0001';
  end if;
  -- The file must sit in this person's folder with a generated name.
  if p_path is null
     or p_path !~ ('^' || v_org::text || '/' || p_membership::text
                   || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|jpeg|png|webp)$') then
    raise exception 'That file could not be attached.' using errcode = 'P0001';
  end if;
  v_ext := substring(p_path from '\.([a-z]+)$');
  insert into private.staff_documents (organisation_id, membership_id, kind, title, path, mime, check_again_on, uploaded_by,
                                       checked_on, check_method, checked_by)
  values (v_org, p_membership, p_kind, v_title, p_path,
          case v_ext when 'pdf' then 'application/pdf' when 'png' then 'image/png'
                     when 'webp' then 'image/webp' else 'image/jpeg' end,
          p_check_again_on, (select auth.uid()), p_checked_on, p_check_method, v_checked_by)
  returning id into v_id;
  perform private.hr_log(v_org, p_membership, 'add_document', jsonb_build_object('document_id', v_id, 'kind', p_kind));
  return v_id;
end;
$function$;

revoke all on function public.hr_add_document(uuid, text, text, text, date, date, text, uuid) from public, anon;
grant execute on function public.hr_add_document(uuid, text, text, text, date, date, text, uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.hr_documents_list(p_membership uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid;
  v_self boolean;
  v_out jsonb;
begin
  select organisation_id into v_org from public.memberships where id = p_membership;
  -- Another business's person gets the same answer as nobody (same_answer_test).
  if v_org is null or not private.is_org_member(v_org) then
    raise exception 'Person not found.' using errcode = 'P0002';
  end if;
  v_self := private.my_membership(v_org) is not distinct from p_membership
            and private.module_member(v_org, 'hr_pay');
  if not v_self and not private.hr_can_person(p_membership, 'hr.view') then
    raise exception 'You cannot see these documents.' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', d.id, 'kind', d.kind, 'title', d.title, 'mime', d.mime,
           'check_again_on', d.check_again_on, 'uploaded_at', d.uploaded_at,
           'uploaded_by_name', coalesce(nullif(p.preferred_name, ''), p.full_name),
           'checked_on', d.checked_on, 'check_method', d.check_method,
           'checked_by_name', case when d.checked_by is not null
                                then private.person_name(c.preferred_name, c.full_name) end)
         order by d.uploaded_at desc, d.id), '[]'::jsonb)
  into v_out
  from private.staff_documents d
  left join public.profiles p on p.id = d.uploaded_by
  left join public.profiles c on c.id = d.checked_by
  where d.membership_id = p_membership;
  if not v_self then
    perform private.hr_log(v_org, p_membership, 'view_documents', null);
  end if;
  return v_out;
end;
$function$;
