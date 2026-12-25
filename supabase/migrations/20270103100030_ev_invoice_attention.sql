-- Taventra Hub · Events invoices 4/5: an overdue invoice in the Action Centre (event_invoice_overdue), and the record of
-- each download of the accountant's file (log_export kind "event_invoices").
-- Plan: docs/superpowers/plans/2026-12-25-events-invoices.md. Tests: supabase/tests/events_invoices_test.sql (V18, V19).
-- The three functions are patched in place, from the versions in 20261230100020 and 20261224… (checked by md5), with only
-- the new kinds added. The item shows the invoice's number: no name and no amount.
do $mig$
declare
  d text;
  v_actions constant text := '2ee4f9a5c6afd0310099485bf5ab2dcb';
  v_kinds constant text := '250ba7394d2737ad9db6d3d206735f50';
  v_export constant text := 'e15544ca710330b7fc023a5ca74681b2';
  block constant text := $blk$  -- Invoices past the day to pay by, with something still owed (people who hold events.invoices).
  if (v_all or 'event_invoice_overdue' = any (p_kinds)) and v_m_events and v_p_events_invoices then
    return query
    select 'event_invoice_overdue',
           case when i.due_on < v_today - 14 then 2 else 3 end,
           i.number, l.name, ((i.due_on + time '23:59') at time zone org.tz), '/events/invoices/' || i.id, i.id, i.location_id
    from public.ev_invoices i
    join public.locations l on l.id = i.location_id
    cross join (select v_tz as tz where v_tz is not null) org
    where i.organisation_id = p_organisation_id and v_m_events and v_p_events_invoices
      and i.kind <> 'credit' and i.due_on < v_today
      and i.total_pence
          > coalesce((select sum(c.total_pence) from public.ev_invoices c where c.credits_id = i.id), 0)
            + coalesce((select sum(case when p.refund then -p.amount_pence else p.amount_pence end)
                        from public.ev_invoice_payments p where p.invoice_id = i.id and p.reversed_at is null), 0);
  end if;

$blk$;
begin
  if (select md5(prosrc) from pg_proc where oid = 'private.action_items_for(uuid,text[])'::regprocedure) <> v_actions
     or (select md5(prosrc) from pg_proc where oid = 'private.action_kind_departments()'::regprocedure) <> v_kinds
     or (select md5(prosrc) from pg_proc where oid = 'public.log_export(uuid,text,jsonb)'::regprocedure) <> v_export then
    raise exception 'The functions to change are not the expected versions; nothing changed.';
  end if;

  d := pg_get_functiondef('private.action_items_for(uuid,text[])'::regprocedure);
  d := replace(d, E'  v_p_events_manage boolean;\n', E'  v_p_events_manage boolean;\n  v_p_events_invoices boolean;\n');
  d := replace(d, $q$'event_hold_due', 'event_task_mine',$q$, $q$'event_hold_due', 'event_invoice_overdue', 'event_task_mine',$q$);
  d := replace(d, $q$    v_p_events_manage := 'events.manage' = any (v_perms);
  end if;
$q$, $q$    v_p_events_manage := 'events.manage' = any (v_perms);
  end if;
  if v_all or p_kinds && array[
    'event_invoice_overdue'
  ]::text[] then
    v_perms := coalesce(v_perms, private.my_permission_keys(p_organisation_id));
    v_p_events_invoices := 'events.invoices' = any (v_perms);
  end if;
$q$);
  d := replace(d, $q$'event_enquiry_waiting', 'event_sheet_unissued', 'event_task_mine'$q$, $q$'event_enquiry_waiting', 'event_invoice_overdue', 'event_sheet_unissued', 'event_task_mine'$q$);
  d := replace(d, '  -- Confirmed events in the next 7 days with no issued function sheet', block || '  -- Confirmed events in the next 7 days with no issued function sheet');
  execute d;

  d := pg_get_functiondef('private.action_kind_departments()'::regprocedure);
  d := replace(d, $q$    ('event_enquiry_waiting',        array['events']),$q$, $q$    ('event_enquiry_waiting',        array['events']),
    ('event_invoice_overdue',        array['events']),$q$);
  execute d;

  d := pg_get_functiondef('public.log_export(uuid,text,jsonb)'::regprocedure);
  d := replace(d, $q$    when 'stock' then private.module_member(p_org, 'stock')$q$, $q$    when 'event_invoices' then private.module_member(p_org, 'events')
      and private.has_permission(p_org, 'events.invoices')
    when 'stock' then private.module_member(p_org, 'stock')$q$);
  d := replace(d, $q$    when 'events' then exists (select 1 from private.rls_department_kind_or_absent_locations('events') k
      where k.organisation_id = p_org and (v_location is null or k.location_id = v_location))
$q$, $q$    when 'events' then exists (select 1 from private.rls_department_kind_or_absent_locations('events') k
      where k.organisation_id = p_org and (v_location is null or k.location_id = v_location))
    when 'event_invoices' then private.ev_can(p_org, v_location, 'events.invoices')
$q$);
  execute d;

  if (select md5(prosrc) from pg_proc where oid = 'private.action_items_for(uuid,text[])'::regprocedure) <> '9340cf9d980f7f17a89964486d134ac8'
     or (select md5(prosrc) from pg_proc where oid = 'private.action_kind_departments()'::regprocedure) <> '99726810e6a93debd0acb3f336b901da'
     or (select md5(prosrc) from pg_proc where oid = 'public.log_export(uuid,text,jsonb)'::regprocedure) <> 'affea54f257de4540c18b9dc9d8e8a2d' then
    raise exception 'The patched functions are not the tested versions; nothing changed.';
  end if;
end
$mig$;
