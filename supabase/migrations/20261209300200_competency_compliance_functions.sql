-- Taventra Hub · Competency compliance: who holds what is required (09/12/2026).
--
-- public.competency_compliance_items(org, within_days)  one row per person × required
--   qualification: status 'valid', 'expiring' (expires within within_days, default 30),
--   'expired' or 'missing', with the certificate that decided it.
-- public.competency_compliance(org, within_days)  one row per person: required, valid,
--   expiring, expired, missing and compliant (nothing expired or missing).
--
-- A person needs a type when a requirement matches their role (or names no role) and one of
-- their departments (or names no department); archived types are ignored. A certificate counts
-- for a type when it is linked to it, or is unlinked and has the same name ignoring case,
-- surrounding spaces and repeated inner spaces. The certificate that expires last wins (no expiry
-- counts as latest).
--
-- Both functions are SECURITY INVOKER and set-based: RLS applies, and they list only people the
-- caller may see (themselves, or people they could manage with staff.view, which carries the
-- location and department scope of private.rls_viewable_members) in businesses where the Staff
-- module is on. Nothing for anonymous visitors.
-- Tests: supabase/tests/competency_compliance_test.sql (C4–C9).

create or replace function public.competency_compliance_items(p_org uuid, p_within_days integer default 30)
returns table (membership_id uuid, qualification_type_id uuid, qualification_name text,
               status text, certificate_id uuid, expires_on date)
language plpgsql
stable
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date;
begin
  if p_within_days is null or p_within_days < 0 or p_within_days > 365 then
    raise exception 'Choose a window between 0 and 365 days.' using errcode = 'P0001';
  end if;
  v_today := private.org_today(p_org);

  return query
  with people as (
    select m.id, m.role_id
    from public.memberships m
    where m.organisation_id = p_org and m.status = 'active'
      and p_org in (select private.rls_module_orgs('staff'))
      and m.id in (select private.rls_viewable_members('staff.view'))
  ),
  required as (
    select distinct pe.id as membership_id, qt.id as type_id, qt.name as type_name
    from people pe
    join public.qualification_requirements q
      on q.organisation_id = p_org
     and (q.role_id is null or q.role_id = pe.role_id)
     and (q.department_id is null
          or exists (select 1 from public.employee_assignments ea
                     where ea.membership_id = pe.id and ea.department_id = q.department_id))
    join public.qualification_types qt
      on qt.id = q.qualification_type_id and qt.archived_at is null
  ),
  best as (
    select distinct on (r.membership_id, r.type_id)
           r.membership_id, r.type_id, c.id as cert_id, c.expires_on as cert_expires
    from required r
    join public.certificates c
      on c.organisation_id = p_org
     and c.membership_id = r.membership_id
     and (c.qualification_type_id = r.type_id
          or (c.qualification_type_id is null
              and regexp_replace(lower(btrim(c.name)), '\s+', ' ', 'g')
                  = regexp_replace(lower(btrim(r.type_name)), '\s+', ' ', 'g')))
    order by r.membership_id, r.type_id, c.expires_on desc nulls first, c.id
  )
  select r.membership_id, r.type_id, r.type_name,
         case
           when b.cert_id is null then 'missing'
           when b.cert_expires is null or b.cert_expires > v_today + p_within_days then 'valid'
           when b.cert_expires >= v_today then 'expiring'
           else 'expired'
         end,
         b.cert_id, b.cert_expires
  from required r
  left join best b on b.membership_id = r.membership_id and b.type_id = r.type_id
  order by r.membership_id, r.type_name;
end;
$$;

create or replace function public.competency_compliance(p_org uuid, p_within_days integer default 30)
returns table (membership_id uuid, required integer, valid integer, expiring integer,
               expired integer, missing integer, compliant boolean)
language sql
stable
set search_path = ''
as $$
  with people as (
    select m.id
    from public.memberships m
    where m.organisation_id = p_org and m.status = 'active'
      and p_org in (select private.rls_module_orgs('staff'))
      and m.id in (select private.rls_viewable_members('staff.view'))
  ),
  items as (
    select i.membership_id, i.status from public.competency_compliance_items(p_org, p_within_days) i
  )
  select pe.id,
         count(i.status)::integer,
         count(*) filter (where i.status = 'valid')::integer,
         count(*) filter (where i.status = 'expiring')::integer,
         count(*) filter (where i.status = 'expired')::integer,
         count(*) filter (where i.status = 'missing')::integer,
         count(*) filter (where i.status in ('expired', 'missing')) = 0
  from people pe
  left join items i on i.membership_id = pe.id
  group by pe.id
  order by pe.id;
$$;

revoke all on function public.competency_compliance_items(uuid, integer) from public, anon;
revoke all on function public.competency_compliance(uuid, integer) from public, anon;
grant execute on function public.competency_compliance_items(uuid, integer) to authenticated;
grant execute on function public.competency_compliance(uuid, integer) to authenticated;
