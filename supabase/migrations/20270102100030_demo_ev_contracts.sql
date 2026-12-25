-- Taventra Hub · Events proposals and contracts 4/4: the Oakmere showcase.
-- Plan: docs/superpowers/plans/2026-12-25-events-contracts.md.
-- The step that adds the events team and the online enquiries keeps its text under the name private.demo_events_online;
-- private.demo_events_staff now runs it and then adds a price list, made-up terms, an accepted proposal and a contract
-- waiting for an answer, in its own block: if that fails, the demo is built without them. Every link says it is a
-- demonstration. Nothing changes until the demo is rebuilt, which happens only when the owner asks.
alter function private.demo_events_staff(uuid, uuid, jsonb) rename to demo_events_online;

create function private.demo_event_contracts(p_org uuid, p_a uuid, p_login uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := private.org_today(p_org);
  v_event uuid;
  v_draft jsonb;
  p record;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_login, 'role', 'authenticated')::text, true);
  perform public.ev_save_seller(p_org, p_a, jsonb_build_object('name', 'Oakmere House (demonstration)',
    'address', E'1 Example Lane\nOakmere', 'phone', '020 7946 0117', 'email', 'events@oakmere-demo.test',
    'vat_registered', true, 'show_ex_vat', false, 'privacy_url', 'https://www.example.com/privacy'));
  for p in select * from (values
    ('Buffet menu', 'Hot and cold buffet with two desserts', 'food', true, 2950),
    ('Three-course menu', 'Chosen two weeks before', 'food', true, 4500),
    ('Arrival drink', 'Sparkling wine or a soft drink', 'drinks', true, 750),
    ('House wine', 'Bottle, red or white', 'drinks', false, 2400),
    ('Terrace hire', 'Until 00:30', 'room', false, 60000),
    ('DJ and dance floor', '19:30 to 00:00', 'equipment', false, 45000)
  ) x(name, note, section, per_person, price)
  loop
    perform public.ev_save_price(p_org, p_a, null, jsonb_build_object('name', p.name, 'note', p.note, 'section', p.section,
      'per_person', p.per_person, 'price_pence', p.price, 'vat_bp', 2000));
  end loop;
  perform public.ev_save_terms(p_org, p_a, jsonb_build_array(
    jsonb_build_object('heading', 'Demonstration only', 'text', 'These words are made up to show the page. They are not terms to copy. A business writes its own and has them checked by a solicitor.'),
    jsonb_build_object('heading', 'Cancellation', 'text', 'Example text: what is charged when an event is cancelled, and how much notice is needed.'),
    jsonb_build_object('heading', 'Final numbers', 'text', 'Example text: the day the final number of guests is due.')));

  select e.id into v_event from public.ev_events e
  where e.organisation_id = p_org and e.location_id = p_a and e.title = 'Morgan 40th birthday';
  if v_event is null then
    raise exception 'the birthday booking is missing';
  end if;
  v_draft := jsonb_build_object('client_name', 'Ellie Morgan', 'guests', 80, 'minimum', 70, 'valid_until', v_today + 10,
    'notes', 'The terrace is yours from 17:00 to decorate.', 'deposit_pence', 50000, 'deposit_due_on', v_today + 5,
    'payments', jsonb_build_array(jsonb_build_object('due_on', v_today + 13, 'amount_pence', 150000)),
    'lines', jsonb_build_array(
      jsonb_build_object('name', 'Buffet menu', 'note', 'Hot and cold buffet with two desserts', 'section', 'food', 'per_person', true, 'price_pence', 2950, 'vat_bp', 2000),
      jsonb_build_object('name', 'Arrival drink', 'note', 'Sparkling wine or a soft drink', 'section', 'drinks', 'per_person', true, 'price_pence', 750, 'vat_bp', 2000),
      jsonb_build_object('name', 'Terrace hire', 'note', 'Until 00:30', 'section', 'room', 'per_person', false, 'quantity', 1, 'price_pence', 60000, 'vat_bp', 2000)));
  perform public.ev_save_draft(p_org, v_event, 'proposal', v_draft, null);
  perform public.ev_record_signature(p_org, (public.ev_issue_document(p_org, v_event, 'proposal', public.ev_preview_document(p_org, v_event, 'proposal') ->> 'check') ->> 'id')::uuid, 'Ellie Morgan', v_today);
  perform public.ev_save_draft(p_org, v_event, 'contract', v_draft, null);
  perform public.ev_issue_document(p_org, v_event, 'contract', public.ev_preview_document(p_org, v_event, 'contract') ->> 'check');
end;
$$;
revoke all on function private.demo_event_contracts(uuid, uuid, uuid) from public, anon, authenticated;

create function private.demo_events_staff(p_org uuid, p_a uuid, p_users jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.demo_events_online(p_org, p_a, p_users);
  if p_users ->> 'login' is null then
    return;
  end if;
  begin
    perform private.demo_event_contracts(p_org, p_a, (p_users ->> 'login')::uuid);
  exception when others then
    raise warning 'demo events contracts skipped: %', sqlerrm;
  end;
end;
$$;
revoke all on function private.demo_events_staff(uuid, uuid, jsonb) from public, anon, authenticated;
