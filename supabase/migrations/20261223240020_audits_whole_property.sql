-- Taventra Hub · Another team's audits (22/12/2026).
-- Audits have no department, and every department manager has audits.manage, so the spa's manager could
-- close the kitchen's audit actions, cancel or approve its audits and rewrite its templates.
-- Now audits.manage lets somebody act on an audit or template when they
--  * cover the whole property (a template for every property: the whole business, as before), or
--  * started that audit, or made that template.
-- Still allowed: whoever is given an action marks it done; whoever started an audit cancels it. Nobody
-- approves their own audit, so approving is for whole-property people. Not changed: reading, starting an
-- audit, making a new template, answering and submitting (au_record_answer and au_submit_run already
-- allow only the person who started it).
-- Previous definitions: au_set_action_status and au_cancel_run 20261223220000_guards_without_an_owner;
-- au_manage_action, au_approve_run, au_save_template and au_set_template_archived
-- 20261204174620_p7b_audit_functions.
-- Rollback: docs/rollback/2026-12-22-department-home-audits-food-safety.sql.

-- p_owner: who started the audit or made the template. An empty owner is nobody's.
create function private.au_can_change(p_org uuid, p_location uuid, p_owner uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select private.au_can(p_org, p_location, 'audits.manage')
     and (p_location is null  -- au_can already asks for the whole business
          or coalesce(p_owner = (select auth.uid()), false)
          or exists (select 1 from private.rls_whole_property_locations() w
                     where w.organisation_id = p_org and w.location_id = p_location));
$$;
revoke all on function private.au_can_change(uuid, uuid, uuid) from public, anon, authenticated;

-- Only the guard changes in each function; everything else stays as it is.
do $p$
declare
  g record;
  v_def text;
begin
  for g in select * from (values
    ('public.au_set_action_status(uuid, text, text, text)',
     'v_manager := private.au_can(a.organisation_id, a.location_id, ''audits.manage'');',
     E'v_manager := private.au_can_change(a.organisation_id, a.location_id,\n    (select r.started_by from public.au_runs r where r.id = a.run_id));'),
    ('public.au_manage_action(uuid, uuid, date)',
     'not private.au_can(a.organisation_id, a.location_id, ''audits.manage'') then',
     E'not private.au_can_change(a.organisation_id, a.location_id,\n       (select r.started_by from public.au_runs r where r.id = a.run_id)) then'),
    ('public.au_cancel_run(uuid)',
     'private.au_can(r.organisation_id, r.location_id, ''audits.manage'')',
     'private.au_can_change(r.organisation_id, r.location_id, r.started_by)'),
    ('public.au_approve_run(uuid, text)',
     'private.au_can(r.organisation_id, r.location_id, ''audits.manage'')',
     'private.au_can_change(r.organisation_id, r.location_id, r.started_by)'),
    ('public.au_save_template(uuid, uuid, uuid, text, text, text, integer, text, jsonb)',
     'private.au_can(p_organisation_id, t.location_id, ''audits.manage'')',
     'private.au_can_change(p_organisation_id, t.location_id, t.created_by)'),
    ('public.au_set_template_archived(uuid, boolean)',
     'private.au_can(t.organisation_id, t.location_id, ''audits.manage'')',
     'private.au_can_change(t.organisation_id, t.location_id, t.created_by)')) x(fn, old, new) loop
    v_def := pg_get_functiondef(g.fn::regprocedure);
    if length(v_def) - length(replace(v_def, g.old, '')) <> length(g.old) then
      raise exception '% has changed: its guard was not found once', g.fn;
    end if;
    execute replace(v_def, g.old, g.new);
  end loop;
end;
$p$;
