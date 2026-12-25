-- Taventra Hub · Events invoices 1/5: the permission "events.invoices".
-- Plan: docs/superpowers/plans/2026-12-25-events-invoices.md. Tests: supabase/tests/events_invoices_test.sql (V1, V15, V16).
-- It opens invoices and payments, and reads enquiries, proposals and contracts. It starts with Owner, Admin and General
-- Manager, and a business can give it to any role. The property and events-team limits apply to it as to events.manage.
-- Previous private.ev_can: 20261222220010. Previous policies: ev_events 20261222220010, ev_enquiries 20261230100010,
-- ev_documents and ev_document_states 20270102100010.

insert into public.permissions (key, module_key, description) values
  ('events.invoices', 'events', 'Issue invoices and credit notes for events, record payments, and read enquiries, proposals and contracts')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select unnest(array['owner', 'admin', 'general_manager']), 'events.invoices'
on conflict do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, 'events.invoices'
from public.roles r
where r.is_system and r.key in ('owner', 'admin', 'general_manager')
on conflict do nothing;

create or replace function private.ev_can(p_org uuid, p_location uuid, p_perm text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.module_member(p_org, 'events')
    and private.has_permission(p_org, p_perm)
    and case when p_location is null then true
             else private.can_access_location(p_org, p_location) end
    -- Running events and their money belongs to the events team. Without a property (business-wide fields and
    -- templates): the events team of any property.
    and (p_perm not in ('events.manage', 'events.sheets', 'events.invoices')
         or exists (select 1 from private.rls_department_kind_or_absent_locations('events') k
                    where k.organisation_id = p_org
                      and (p_location is null or k.location_id = p_location)));
$$;
revoke all on function private.ev_can(uuid, uuid, text) from public, anon, authenticated;

create function private.ev_require_invoices(p_org uuid, p_location uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_location is null or not coalesce(private.ev_can(p_org, p_location, 'events.invoices'), false)
     or not exists (select 1 from public.locations l where l.id = p_location and l.organisation_id = p_org) then
    raise exception 'You cannot work with invoices at this property.' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.ev_require_invoices(uuid, uuid) from public, anon, authenticated;

-- What events.invoices reads: bookings of any status, enquiries, and sent proposals and contracts (not drafts).
-- The existing policies are widened, not doubled: one policy per table is quicker.
alter policy "Events users can view events at their properties" on public.ev_events using (
  coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
  and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
       or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  and (
    ((coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
      or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false)
      or coalesce(organisation_id in (select private.rls_permission_orgs('events.invoices')), false))
     and coalesce((organisation_id, location_id) in
                  (select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('events') k), false))
    or coalesce(organisation_id in (select private.rls_permission_orgs('events.menu')), false)
    or (status in ('confirmed', 'completed')
        and (coalesce(organisation_id in (select private.rls_permission_orgs('events.view')), false)
             or coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
             or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false)
             or coalesce(id in (select private.rls_reader_events()), false)))
  )
);
alter policy "Events managers can view enquiries at their properties" on public.ev_enquiries using (
  coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
  and (coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
       or coalesce(organisation_id in (select private.rls_permission_orgs('events.invoices')), false))
  and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
       or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  and coalesce((organisation_id, location_id) in
               (select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('events') k), false)
);
alter policy "Events managers can view issued documents" on public.ev_documents using (
  (coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
   or coalesce(organisation_id in (select private.rls_permission_orgs('events.invoices')), false))
  and event_id in (select e.id from public.ev_events e
                   where (e.organisation_id, e.location_id) in
                         (select k.organisation_id, k.location_id
                          from private.rls_department_kind_or_absent_locations('events') k))
);

create or replace function public.ev_document_states(p_org uuid, p_event uuid)
returns table (document_id uuid, state text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e public.ev_events;
begin
  select * into e from public.ev_events where id = p_event and organisation_id = p_org;
  if not coalesce(private.ev_can(p_org, e.location_id, 'events.invoices'), false) or e.id is null then
    perform private.ev_require_manage(p_org, e.location_id);
  end if;
  return query select d.id, private.ev_document_state(d, e) from public.ev_documents d where d.event_id = e.id;
end;
$$;
revoke all on function public.ev_document_states(uuid, uuid) from public, anon;
grant execute on function public.ev_document_states(uuid, uuid) to authenticated;
