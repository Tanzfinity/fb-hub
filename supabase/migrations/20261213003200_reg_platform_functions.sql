-- Taventra Hub · Regulatory Intelligence R1 (3/5): Console functions for the shared library.
-- Design: docs/superpowers/specs/2026-12-11-regulatory-intelligence-design.md §5, §10, §12.
--
-- Only a platform admin with a two-step sign-in (aal2) can verify a version, correct an item's facts,
-- add or switch on a source, or decide a Library candidate. Facts are the confirmed metadata (document
-- type, effective date, nations, areas); official text is never typed in or changed here.
-- Every change writes an immutable reg_events row with the admin as actor.
-- Tests: supabase/tests/regulatory_test.sql (G11, G12).

create or replace function private.check_reg_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not private.is_platform_admin() or not private.session_is_aal2() then
    raise exception 'Taventra admin with two-step sign-in required.' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.check_reg_admin() from public, anon, authenticated;

-- Applies the fact keys of p_facts to an item; any other key (title, text, ...) is ignored.
create or replace function private.reg_apply_facts(p_item uuid, p_facts jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facts jsonb := coalesce(p_facts, '{}');
begin
  if jsonb_typeof(v_facts) <> 'object' then
    raise exception 'invalid_facts' using errcode = 'P0001';
  end if;
  update public.reg_items i set
    doc_type = case when v_facts ? 'doc_type' then v_facts ->> 'doc_type' else i.doc_type end,
    effective_from = case when v_facts ? 'effective_from' then (v_facts ->> 'effective_from')::date else i.effective_from end,
    jurisdictions = case when v_facts ? 'jurisdictions'
                         then array(select jsonb_array_elements_text(v_facts -> 'jurisdictions')) else i.jurisdictions end,
    categories = case when v_facts ? 'categories'
                      then array(select jsonb_array_elements_text(v_facts -> 'categories')) else i.categories end,
    area_keys = case when v_facts ? 'areas'
                     then array(select jsonb_array_elements_text(v_facts -> 'areas')) else i.area_keys end,
    department_kinds = case when v_facts ? 'department_kinds'
                            then array(select jsonb_array_elements_text(v_facts -> 'department_kinds')) else i.department_kinds end,
    updated_at = now()
  where i.id = p_item;
  if not found then
    raise exception 'item_not_found' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function private.reg_apply_facts(uuid, jsonb) from public, anon, authenticated;

create or replace function public.reg_admin_verify(p_version uuid, p_decision text, p_facts jsonb, p_notes text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item uuid;
  v_facts jsonb := coalesce(p_facts, '{}') - 'title' - 'text';
begin
  perform private.check_reg_admin();
  if p_decision is null or p_decision not in ('verified', 'rejected', 'needs_more') then
    raise exception 'invalid_decision' using errcode = 'P0001';
  end if;
  if p_notes is not null and char_length(p_notes) > 4000 then
    raise exception 'invalid_notes' using errcode = 'P0001';
  end if;
  select item_id into v_item from public.reg_item_versions where id = p_version;
  if v_item is null then
    raise exception 'version_not_found' using errcode = 'P0001';
  end if;
  insert into public.reg_verifications (version_id, verifier, decision, facts, notes)
  values (p_version, (select auth.uid()), p_decision, v_facts, nullif(btrim(coalesce(p_notes, '')), ''));
  if p_decision = 'verified' then
    perform private.reg_apply_facts(v_item, v_facts);
    update public.reg_items set status = 'verified', updated_at = now()
    where id = v_item and status not in ('superseded', 'withdrawn');
  elsif p_decision = 'needs_more' then
    update public.reg_items set status = 'awaiting_verification', updated_at = now()
    where id = v_item and status not in ('verified', 'superseded', 'withdrawn');
  end if;
  insert into public.reg_events (item_id, version_id, kind, actor, detail)
  values (v_item, p_version, p_decision, (select auth.uid()), jsonb_build_object('facts', v_facts));
end;
$$;

create or replace function public.reg_admin_item_facts(p_item uuid, p_facts jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.check_reg_admin();
  perform private.reg_apply_facts(p_item, p_facts);
  insert into public.reg_events (item_id, kind, actor, detail)
  values (p_item, 'facts_changed', (select auth.uid()),
          jsonb_build_object('facts', coalesce(p_facts, '{}') - 'title' - 'text'));
end;
$$;

create or replace function public.reg_admin_source_save(p_source jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := nullif(p_source ->> 'id', '')::uuid;
  v_new boolean := v_id is null;
begin
  perform private.check_reg_admin();
  if v_new then
    insert into public.reg_sources (key, authority, name, homepage_url, feed_url, method, jurisdictions, categories,
                                    check_interval, terms_note, verified_by, verified_at)
    values (p_source ->> 'key', p_source ->> 'authority', p_source ->> 'name', p_source ->> 'homepage_url',
            p_source ->> 'feed_url', p_source ->> 'method',
            array(select jsonb_array_elements_text(coalesce(p_source -> 'jurisdictions', '[]'))),
            array(select jsonb_array_elements_text(coalesce(p_source -> 'categories', '[]'))),
            coalesce((p_source ->> 'check_interval')::interval, interval '6 hours'), p_source ->> 'terms_note',
            (select auth.uid()), now())
    returning id into v_id;
  else
    update public.reg_sources set
      authority = coalesce(p_source ->> 'authority', authority),
      name = coalesce(p_source ->> 'name', name),
      homepage_url = coalesce(p_source ->> 'homepage_url', homepage_url),
      feed_url = coalesce(p_source ->> 'feed_url', feed_url),
      method = coalesce(p_source ->> 'method', method),
      jurisdictions = case when p_source ? 'jurisdictions'
                           then array(select jsonb_array_elements_text(p_source -> 'jurisdictions')) else jurisdictions end,
      categories = case when p_source ? 'categories'
                        then array(select jsonb_array_elements_text(p_source -> 'categories')) else categories end,
      check_interval = coalesce((p_source ->> 'check_interval')::interval, check_interval),
      terms_note = case when p_source ? 'terms_note' then p_source ->> 'terms_note' else terms_note end,
      verified_by = (select auth.uid()), verified_at = now(), updated_at = now()
    where id = v_id;
    if not found then
      raise exception 'source_not_found' using errcode = 'P0001';
    end if;
  end if;
  insert into public.reg_events (source_id, kind, actor, detail)
  values (v_id, case when v_new then 'source_added' else 'source_changed' end, (select auth.uid()), p_source - 'id');
  return v_id;
end;
$$;

create or replace function public.reg_admin_source_enable(p_source uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.check_reg_admin();
  update public.reg_sources set
    enabled = coalesce(p_on, false),
    status = case when coalesce(p_on, false) then (case when status = 'disabled' then 'not_checked' else status end)
                  else 'disabled' end,
    next_check_at = case when coalesce(p_on, false) then now() else null end,
    consecutive_failures = case when coalesce(p_on, false) then 0 else consecutive_failures end,
    updated_at = now()
  where id = p_source;
  if not found then
    raise exception 'source_not_found' using errcode = 'P0001';
  end if;
  insert into public.reg_events (source_id, kind, actor)
  values (p_source, case when coalesce(p_on, false) then 'source_enabled' else 'source_disabled' end, (select auth.uid()));
end;
$$;

-- The Console's view of source health, including the last error that readers cannot see.
create or replace function public.reg_admin_sources()
returns table (id uuid, key text, authority text, name text, method text, enabled boolean, status text,
               last_success_at timestamptz, last_item_at timestamptz, next_check_at timestamptz,
               consecutive_failures integer, last_error text, simulated boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not private.is_platform_admin() then
    raise exception 'Taventra admin required.' using errcode = '42501';
  end if;
  return query
  select s.id, s.key, s.authority, s.name, s.method, s.enabled, s.status, s.last_success_at, s.last_item_at,
         s.next_check_at, s.consecutive_failures, s.last_error, s.simulated
  from public.reg_sources s
  order by s.authority, s.name;
end;
$$;

create or replace function public.reg_admin_candidate_add(p_candidate jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.check_reg_admin();
  insert into public.reg_library_candidates (title, official_url, authority, doc_type, category, nations, relevance, evidence)
  values (p_candidate ->> 'title', p_candidate ->> 'official_url', p_candidate ->> 'authority', p_candidate ->> 'doc_type',
          p_candidate ->> 'category', array(select jsonb_array_elements_text(coalesce(p_candidate -> 'nations', '[]'))),
          p_candidate ->> 'relevance', p_candidate ->> 'evidence')
  returning id into v_id;
  return v_id;
end;
$$;

-- Approving creates the Library item (status detected). Nothing shows in the Library until the
-- monitor has fetched it (R2 queues the first fetch).
create or replace function public.reg_admin_candidate_decide(p_candidate uuid, p_decision text, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.reg_library_candidates%rowtype;
  v_item uuid;
begin
  perform private.check_reg_admin();
  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception 'invalid_decision' using errcode = 'P0001';
  end if;
  select * into c from public.reg_library_candidates where id = p_candidate for update;
  if c.id is null then
    raise exception 'candidate_not_found' using errcode = 'P0001';
  end if;
  if c.decision is not null then
    raise exception 'already_decided' using errcode = 'P0001';
  end if;
  if p_decision = 'approved' then
    insert into public.reg_items (canonical_url, title, authority, doc_type, jurisdictions, categories, in_library,
                                  library_added_by, library_added_at)
    values (c.official_url, c.title, c.authority, c.doc_type, c.nations, array[c.category], true,
            (select auth.uid()), now())
    on conflict (canonical_url) do update
      set in_library = true, library_added_by = excluded.library_added_by, library_added_at = excluded.library_added_at,
          updated_at = now()
    returning id into v_item;
    insert into public.reg_events (item_id, kind, actor, detail)
    values (v_item, 'library_added', (select auth.uid()), jsonb_build_object('candidate', c.id));
  end if;
  update public.reg_library_candidates
  set decision = p_decision, decision_note = nullif(btrim(coalesce(p_note, '')), ''),
      decided_by = (select auth.uid()), decided_at = now(), item_id = v_item
  where id = c.id;
  return v_item;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['public.reg_admin_verify(uuid, text, jsonb, text)', 'public.reg_admin_item_facts(uuid, jsonb)',
                           'public.reg_admin_source_save(jsonb)', 'public.reg_admin_source_enable(uuid, boolean)',
                           'public.reg_admin_sources()', 'public.reg_admin_candidate_add(jsonb)',
                           'public.reg_admin_candidate_decide(uuid, text, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end
$$;
