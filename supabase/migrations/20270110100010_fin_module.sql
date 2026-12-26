-- Taventra Hub · Finance Part 1 (1/6): the module, its permissions and who may use it (26/12/2026).
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 1.
--
--  * Module "finance" (Finance), optional, needs no other module and is not limited by department.
--    Nobody gets it here: grants come from the platform admin (admin_* functions), as for every module.
--  * finance.view, .bills, .budget, .approve_budget, .manage: owner and admin have all five; the
--    general manager views, enters bills and drafts budgets. No other role template has any.
--  * Every finance call needs the module, the permission and a two-step sign-in (aal2). Property
--    figures need the whole property (an assignment without a department, or access to all): a
--    department manager given finance.view sees no property. Business-wide figures need the whole business.
--  * private.require_finance() is the one check that every public.fin_* function starts with.
-- Tests: supabase/tests/fin_module_test.sql.

insert into public.modules (key, name, description, category, depends_on, status, sort_order, department_scoped)
values ('finance', 'Finance',
        'Monthly profit and loss from sales to net profit for each property and the whole business, with bills, regular costs and next year''s budget. Works with any accounting software, or none.',
        'operations', '{}', 'available', 140, false)
on conflict (key) do update
  set status = 'available', name = excluded.name, description = excluded.description,
      category = excluded.category, depends_on = excluded.depends_on, department_scoped = excluded.department_scoped;

insert into public.permissions (key, module_key, description) values
  ('finance.view', 'finance', 'See the profit and loss, bills and budgets of their properties (needs two-step sign-in)'),
  ('finance.bills', 'finance', 'Add and correct bills and regular monthly costs, and close a month'),
  ('finance.budget', 'finance', 'Draft budgets for their properties'),
  ('finance.approve_budget', 'finance', 'Approve budgets drafted by someone else'),
  ('finance.manage', 'finance', 'Finance settings: companies, who counts each figure, and reopening a locked month')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select k, p from unnest(array['owner', 'admin']) k
  cross join unnest(array['finance.view', 'finance.bills', 'finance.budget', 'finance.approve_budget', 'finance.manage']) p
union
select 'general_manager', p from unnest(array['finance.view', 'finance.bills', 'finance.budget']) p
on conflict do nothing;

-- Existing businesses' system roles follow their templates.
insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key like 'finance.%'
on conflict do nothing;

create function private.fin_can(p_org uuid, p_perm text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select private.module_member(p_org, 'finance')
    and private.has_permission(p_org, p_perm)
    and private.session_is_aal2();
$$;

-- The caller's whole properties in this business.
create function private.fin_locations(p_org uuid)
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select x.location_id from private.rls_whole_property_locations() x where x.organisation_id = p_org;
$$;

create function private.fin_whole_business(p_org uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select p_org in (select private.rls_whole_business_orgs());
$$;

-- p_location null means the whole business.
create function private.require_finance(p_org uuid, p_perm text, p_location uuid)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.fin_can(p_org, p_perm), false)
     or not coalesce(case when p_location is null then private.fin_whole_business(p_org)
                          else p_location in (select private.fin_locations(p_org)) end, false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
end;
$$;

revoke all on function private.fin_can(uuid, text), private.fin_locations(uuid), private.fin_whole_business(uuid),
  private.require_finance(uuid, text, uuid) from public, anon, authenticated;
