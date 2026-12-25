-- Taventra Hub · Events proposals and contracts 3/4: the organiser's page.
-- Plan: docs/superpowers/plans/2026-12-25-events-contracts.md. Tests: supabase/tests/events_contracts_test.sql (C7–C11, C13, C14).
--  * ev_public_document(token): the document behind a private link. Null for a wrong code, the module off or the business
--    closed: the reason is never given away. The wording is shown only while it can be accepted, or once it has been.
--  * ev_public_accept: the typed full name. Same form check as the enquiry form. Accepting does not confirm the booking.
-- Answers: {"error": "EV404"} no such link, "EV409" can no longer be accepted, "EV429" busy; 22023 not valid.

create function private.ev_document_by_token(p_token text)
returns table (document_id uuid, event_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.event_id
  from private.ev_document_links k
  join public.ev_documents d on d.id = k.document_id
  join public.organisations o on o.id = d.organisation_id and o.archived_at is null and o.suspended_at is null
  where p_token ~ '^[A-Za-z0-9_-]{43}$'
    and k.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and private.module_enabled(d.organisation_id, 'events');
$$;
revoke all on function private.ev_document_by_token(text) from public, anon, authenticated;

create function public.ev_public_document(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('state', s.state, 'kind', d.kind, 'version', d.version, 'issued_at', d.issued_at,
      'venue', d.content #>> '{seller,name}', 'phone', d.content #>> '{seller,phone}', 'demo', o.is_demo,
      'newer', exists (select 1 from public.ev_documents n where n.event_id = d.event_id and n.kind = d.kind
                       and n.version > d.version and n.withdrawn_at is null))
    || case when s.state in ('open', 'accepted') then jsonb_build_object('fingerprint', d.fingerprint,
      -- where a line goes on the function sheet is the venue's own business
      'content', jsonb_set(d.content, '{lines}', (select jsonb_agg(l.v - 'section' order by l.ord)
                                                  from jsonb_array_elements(d.content -> 'lines') with ordinality l(v, ord))))
      else '{}' end
    || case when s.state = 'accepted' then jsonb_build_object('accepted',
      jsonb_build_object('name', d.accepted_name, 'on', d.accepted_on, 'at', d.accepted_at, 'how', d.accepted_how)) else '{}' end
  from private.ev_document_by_token(p_token) k
  join public.ev_documents d on d.id = k.document_id
  join public.ev_events e on e.id = k.event_id
  join public.organisations o on o.id = d.organisation_id
  cross join lateral (select private.ev_document_state(d, e) as state) s;
$$;
revoke all on function public.ev_public_document(text) from public;
grant execute on function public.ev_public_document(text) to anon, authenticated;

create function public.ev_public_accept(p_token text, p_name text, p_challenge text, p_signature text, p_solution text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
declare
  k record;
  d public.ev_documents;
  e public.ev_events;
  v_name text := private.ev_signatory(p_name);
begin
  perform private.challenge_spend(p_challenge, p_signature, p_solution, private.access_challenge_bits() + 1);
  -- From here a refusal is an answer and not an error: an error would undo the spent form check too.
  select * into k from private.ev_document_by_token(p_token);
  if k.document_id is null then
    return jsonb_build_object('error', 'EV404');
  end if;
  begin
    -- the booking first, as everywhere: nobody can move it, or send a new version, while this runs
    select * into e from public.ev_events where id = k.event_id for update;
    select * into d from public.ev_documents where id = k.document_id for update;
  exception when lock_not_available then
    return jsonb_build_object('error', 'EV429');
  end;
  -- the manager may have replaced the link while this waited for the lock
  if not exists (select 1 from private.ev_document_by_token(p_token) x where x.document_id = k.document_id) then
    return jsonb_build_object('error', 'EV404');
  end if;
  if d.id is null or private.ev_document_state(d, e) <> 'open' then
    return jsonb_build_object('error', 'EV409');
  end if;
  perform private.ev_document_accept(d, v_name, 'online', private.org_today(d.organisation_id), null);

  -- Tell the people who run events there: what and when, never who. The acceptance matters more than the alert.
  begin
    perform private.notify(d.organisation_id, p.user_id, 'events.document',
      case d.kind when 'contract' then 'Contract accepted: ' else 'Proposal accepted: ' end || case e.event_type
        when 'wedding' then 'Wedding' when 'private_dining' then 'Private dining' when 'party' then 'Party'
        when 'conference' then 'Conference' when 'meeting' then 'Meeting' when 'funeral' then 'Funeral or wake'
        when 'christmas' then 'Christmas party' else 'Other event'
      end || ', ' || to_char(e.starts_at at time zone coalesce(o.timezone, 'Europe/London'), 'DD/MM/YYYY'),
      l.name, '/events/' || e.id || '?tab=documents', true)
    from private.ev_enquiry_recipients(d.organisation_id, e.location_id) p(user_id)
    join public.locations l on l.id = e.location_id
    join public.organisations o on o.id = d.organisation_id;
  exception when others then
    raise warning 'ev_public_accept: alert not sent (%)', sqlstate;
  end;
  return jsonb_build_object('state', 'accepted');
end;
$$;
revoke all on function public.ev_public_accept(text, text, text, text, text) from public;
grant execute on function public.ev_public_accept(text, text, text, text, text) to anon, authenticated;
