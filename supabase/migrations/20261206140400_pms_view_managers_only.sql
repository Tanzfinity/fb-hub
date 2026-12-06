-- Taventra Hub · Hotel PMS (Guestline RezLynx): pms.view for managers only (plan ruling R2
-- amended, spec §6 "manager templates get pms.view").
--
-- 20261206140000 gave pms.view to every template holding rota.view, which is every template,
-- so Team member, Supervisor and HR & Payroll could see occupancy figures once the module was
-- on. pms.view now stays only on templates holding pms.manage or rota.manage (Owner, Admin,
-- General Manager, Manager, Department Manager, Duty Manager, Head Chef). It is removed from
-- the other templates and from businesses' system roles of those templates. Custom roles are
-- not touched.

delete from public.role_template_permissions rtp
where rtp.permission_key = 'pms.view'
  and rtp.role_key not in (
    select t.role_key from public.role_template_permissions t
    where t.permission_key in ('pms.manage', 'rota.manage'));

delete from public.role_permissions rp
using public.roles r
where rp.role_id = r.id
  and rp.permission_key = 'pms.view'
  and r.is_system
  and r.key not in (
    select t.role_key from public.role_template_permissions t
    where t.permission_key in ('pms.manage', 'rota.manage'));
