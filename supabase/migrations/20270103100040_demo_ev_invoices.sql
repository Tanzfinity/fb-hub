-- Taventra Hub · Events invoices 5/5: the Oakmere showcase.
-- Plan: docs/superpowers/plans/2026-12-25-events-invoices.md. Tests: supabase/tests/showcase_demo_test.sql.
-- The step up to the contracts keeps its text under the name private.demo_events_documents; private.demo_events_staff now
-- runs it and then adds invoice details that cannot be paid into (all zeros), a paid deposit invoice and a second payment
-- invoice that is still to pay, in its own block: if that fails, the demo is built without them. Every invoice of a
-- demonstration says so (content.demo). Nothing changes until the demo is rebuilt, which happens only when the owner asks.
alter function private.demo_events_staff(uuid, uuid, jsonb) rename to demo_events_documents;

create function private.demo_event_invoices(p_org uuid, p_a uuid, p_login uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := private.org_today(p_org);
  v_event uuid;
  v_invoice uuid;
  v_draft jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_login, 'role', 'authenticated')::text, true);
  perform public.ev_save_invoice_settings(p_org, p_a, jsonb_build_object('legal_name', 'Oakmere House (demonstration)',
    'address', E'1 Example Lane\nOakmere', 'phone', '020 7946 0117', 'email', 'events@oakmere-demo.test', 'vat_number', 'GB000000000',
    'payment_days', 14, 'payment_note', 'Demonstration only. Please do not pay.', 'bank_name', 'Demonstration account',
    'sort_code', '00-00-00', 'account_number', '00000000', 'prefix', 'OAK', 'first_number', 1));
  select e.id into v_event from public.ev_events e
  where e.organisation_id = p_org and e.location_id = p_a and e.title = 'Morgan 40th birthday';
  if v_event is null then
    raise exception 'the birthday booking is missing';
  end if;
  v_draft := jsonb_build_object('client_name', 'Ellie Morgan', 'client_address', E'2 Example Road\nOakmere',
    'lines', jsonb_build_array(jsonb_build_object('name', 'Deposit', 'note', 'Morgan 40th birthday', 'quantity', 1, 'price_pence', 50000, 'vat_bp', 2000)));
  perform public.ev_save_invoice_draft(p_org, v_event, 'deposit', v_draft, null);
  v_invoice := (public.ev_issue_invoice(p_org, v_event, 'deposit', public.ev_preview_invoice(p_org, v_event, 'deposit') ->> 'check') ->> 'id')::uuid;
  perform public.ev_record_payment(p_org, v_invoice, 50000, v_today, 'bank', 'MORGAN DEPOSIT', false, false, 50000);
  perform public.ev_save_invoice_draft(p_org, v_event, 'interim', v_draft || jsonb_build_object('due_on', v_today + 13,
    'lines', jsonb_build_array(jsonb_build_object('name', 'Second payment', 'note', 'Morgan 40th birthday', 'quantity', 1, 'price_pence', 150000, 'vat_bp', 2000))), null);
  perform public.ev_issue_invoice(p_org, v_event, 'interim', public.ev_preview_invoice(p_org, v_event, 'interim') ->> 'check');
end;
$$;
revoke all on function private.demo_event_invoices(uuid, uuid, uuid) from public, anon, authenticated;

create function private.demo_events_staff(p_org uuid, p_a uuid, p_users jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.demo_events_documents(p_org, p_a, p_users);
  if p_users ->> 'login' is null then
    return;
  end if;
  begin
    perform private.demo_event_invoices(p_org, p_a, (p_users ->> 'login')::uuid);
  exception when others then
    raise warning 'demo events invoices skipped: %', sqlerrm;
  end;
end;
$$;
revoke all on function private.demo_events_staff(uuid, uuid, jsonb) from public, anon, authenticated;
