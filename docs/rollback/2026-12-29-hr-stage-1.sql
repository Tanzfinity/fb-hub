-- Taventra Hub · Roll back of the six HR migrations of 29/12/2026 (20270116200010 to 20270116200060).
-- Run only the parts you need, and put the app back to its earlier version first: the new screens call these functions.
-- What is lost: the reasons for leaving, and the date, method and name on right-to-work checks. Export them first if needed.

-- 20270116200060_staff_turnover: no data.
drop function if exists public.staff_turnover(uuid, date, date);
CREATE OR REPLACE FUNCTION public.team_leavers(p_org uuid, p_from date, p_to date)
 RETURNS TABLE(left_at timestamp with time zone, full_name text, joined_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (private.module_member(p_org, 'staff')
          and private.has_permission(p_org, 'staff.view')
          and private.has_permission(p_org, 'locations.access_all')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of up to a year.' using errcode = 'P0001';
  end if;
  return query
  select al.occurred_at,
    case when p.id is null then 'Former team member' else private.person_name(p.preferred_name, p.full_name) end,
    nullif(al.changes ->> 'joined_at', '')::timestamptz
  from public.audit_logs al
  left join public.profiles p on p.id = private.try_uuid(al.changes ->> 'user_id')
  where al.organisation_id = p_org and al.entity_type = 'memberships' and al.action = 'delete'
    and (al.occurred_at at time zone 'Europe/London')::date between p_from and p_to
  order by al.occurred_at desc;
end;
$function$;

-- 20270116200050_leaving_reasons: DELETES the reasons.
drop function if exists public.member_dates_list(uuid);
drop trigger if exists memberships_forget_leaving_reason on public.memberships;
drop function if exists private.leaving_reason_forget();
drop function if exists public.set_member_dates(uuid, date, date, boolean, text);
drop table if exists private.leaving_reasons;
create or replace function public.set_member_dates(p_membership uuid, p_starts_on date, p_ends_on date, p_end_now boolean DEFAULT false)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m public.memberships;
  v_today date;
  v_end date := p_ends_on;
begin
  select * into m from public.memberships where id = p_membership for update;
  perform private.check_member_manageable(m, 'change the dates of');
  v_today := private.org_today(m.organisation_id);
  if p_end_now then
    v_end := least(coalesce(v_end, v_today), v_today);
  end if;
  if p_starts_on is not null and v_end is not null and v_end < p_starts_on then
    raise exception 'The end date must be on or after the start date.' using errcode = '22023';
  end if;
  if v_end is not null and exists (
       select 1 from public.roles r where r.id = m.role_id and r.key = 'owner') then
    perform 1 from public.organisations o where o.id = m.organisation_id for no key update;
  end if;
  if v_end is not null and exists (
       select 1 from public.roles r where r.id = m.role_id and r.key = 'owner')
     and not exists (
       select 1 from public.memberships o join public.roles r on r.id = o.role_id
       where o.organisation_id = m.organisation_id and o.id <> m.id and r.key = 'owner'
         and o.status = 'active' and o.deleted_at is null and o.ends_on is null) then
    raise exception 'An organisation must keep at least one active owner.' using errcode = 'P0001';
  end if;

  update public.memberships
  set starts_on = p_starts_on,
      ends_on = v_end,
      status = case when v_end is not null and (p_end_now or v_end < v_today) then 'suspended' else status end
  where id = m.id;
  update public.staff_profiles set start_date = p_starts_on
  where membership_id = m.id and start_date is distinct from p_starts_on;

  return case
    when v_end is not null and (p_end_now or v_end < v_today) then 'ended'
    when v_end is not null then 'leaving'
    else 'saved' end;
end;
$function$;
revoke all on function public.set_member_dates(uuid, date, date, boolean) from public, anon;
grant execute on function public.set_member_dates(uuid, date, date, boolean) to authenticated;

-- 20270116200040_hr_documents_overview: the access log's lines and its wider list of actions stay (a record is not deleted).
drop function if exists public.hr_documents_overview(uuid);

-- 20270116200030_right_to_work_checks: DELETES date, method and who checked. The documents stay.
drop function if exists public.hr_add_document(uuid, text, text, text, date, date, text, uuid);
create or replace function public.hr_add_document(p_membership uuid, p_kind text, p_title text,
                                                  p_path text, p_check_again_on date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_id uuid;
  v_title text := btrim(coalesce(p_title, ''));
  v_ext text;
begin
  select organisation_id into v_org from public.memberships where id = p_membership and deleted_at is null;
  if v_org is null then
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
  -- The file must sit in this person's folder with a generated name.
  if p_path is null
     or p_path !~ ('^' || v_org::text || '/' || p_membership::text
                   || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|jpeg|png|webp)$') then
    raise exception 'That file could not be attached.' using errcode = 'P0001';
  end if;
  v_ext := substring(p_path from '\.([a-z]+)$');
  insert into private.staff_documents (organisation_id, membership_id, kind, title, path, mime, check_again_on, uploaded_by)
  values (v_org, p_membership, p_kind, v_title, p_path,
          case v_ext when 'pdf' then 'application/pdf' when 'png' then 'image/png'
                     when 'webp' then 'image/webp' else 'image/jpeg' end,
          p_check_again_on, (select auth.uid()))
  returning id into v_id;
  perform private.hr_log(v_org, p_membership, 'add_document', jsonb_build_object('document_id', v_id, 'kind', p_kind));
  return v_id;
end;
$$;
revoke all on function public.hr_add_document(uuid, text, text, text, date) from public, anon;
grant execute on function public.hr_add_document(uuid, text, text, text, date) to authenticated;
create or replace function public.hr_documents_list(p_membership uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_self boolean;
  v_out jsonb;
begin
  select organisation_id into v_org from public.memberships where id = p_membership;
  if v_org is null then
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
           'uploaded_by_name', coalesce(nullif(p.preferred_name, ''), p.full_name))
         order by d.uploaded_at desc, d.id), '[]'::jsonb)
  into v_out
  from private.staff_documents d
  left join public.profiles p on p.id = d.uploaded_by
  where d.membership_id = p_membership;
  if not v_self then
    perform private.hr_log(v_org, p_membership, 'view_documents', null);
  end if;
  return v_out;
end;
$$;
alter table private.staff_documents drop constraint if exists staff_documents_check_whole,
  drop column if exists checked_on, drop column if exists check_method, drop column if exists checked_by;

-- 20270116200020_reg_tips_code_2027: the old code goes back to the Library list only if it was there. The new item is kept
-- (events and versions are immutable) but leaves the Library.
with n as (
  update public.reg_items set in_library = false, updated_at = now()
  where canonical_url = 'https://www.gov.uk/government/publications/fair-and-transparent-distribution-of-tips-revised-statutory-code-of-practice'
  returning id)
update public.reg_items o set superseded_by = null, updated_at = now(),
  status = case when o.status = 'superseded' then 'awaiting_verification' else o.status end
from n where o.superseded_by = n.id;
drop function if exists private.reg_replace_document(text, text, date, text);

-- 20270116200010_minimum_wage_april_2027.
delete from private.minimum_wage_rates where effective_from = date '2027-04-01';
