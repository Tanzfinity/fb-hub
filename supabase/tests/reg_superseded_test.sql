-- Taventra Hub · a Library document replaced by a newer one (29/12/2026: the tips code).
-- Self-rolling-back. success → "REG SUPERSEDED TESTS PASSED (4/4)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  old_url text := 'https://www.gov.uk/government/publications/test-old-' || sfx;
  new_url text := 'https://www.gov.uk/government/publications/test-new-' || sfx;
  a uuid; i_old uuid; i_new uuid; org uuid; u uuid := gen_random_uuid(); n int; v text; passed int := 0;
begin
  -- R1 The revised tips code is a candidate, and the withdrawn one is no longer waiting for a decision
  select count(*) into n from public.reg_library_candidates
  where official_url = 'https://www.gov.uk/government/publications/fair-and-transparent-distribution-of-tips-revised-statutory-code-of-practice'
    and category = 'employment' and nations = array['england', 'wales', 'scotland'] and evidence like '[V] 29/12/2026:%';
  if n <> 1 or exists (select 1 from public.reg_library_candidates
     where official_url = 'https://www.gov.uk/government/publications/distributing-tips-fairly-statutory-code-of-practice'
       and decision is null) then
    raise exception 'REG SUPERSEDED TEST FAILED: R1 candidates';
  end if;
  passed := passed + 1;

  -- R2 Only migrations and platform code may use it
  if has_function_privilege('authenticated', 'private.reg_replace_document(text, text, date, text)', 'execute')
     or has_function_privilege('anon', 'private.reg_replace_document(text, text, date, text)', 'execute') then
    raise exception 'REG SUPERSEDED TEST FAILED: R2 reachable';
  end if;
  passed := passed + 1;

  insert into public.reg_library_candidates (title, official_url, authority, doc_type, category, nations, relevance, evidence)
  values ('Old ' || sfx, old_url, 'Test', 'guidance', 'employment', '{england}', 'r', 'e'),
         ('New ' || sfx, new_url, 'Test', 'guidance', 'employment', '{england}', 'r', 'e');

  -- R3 The old one was in the Library: the new one takes its place, unverified, and the old one is
  --    marked replaced. The business's own assessment of the old one stays; the new one has none.
  insert into public.reg_items (canonical_url, title, categories, in_library, status) values (old_url, 'Old', '{employment}', true, 'verified')
  returning id into i_old;
  update public.reg_library_candidates set decision = 'approved', item_id = i_old where official_url = old_url;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rs-' || sfx || '@example.test', now(), now(), now());
  insert into public.organisations (name, slug) values ('RS Org', 'rs-' || sfx) returning id into org;
  insert into public.reg_assessments (organisation_id, item_id, status) values (org, i_old, 'implemented') returning id into a;
  perform private.reg_replace_document(old_url, new_url, date '2027-01-01', 'Withdrawn');
  select id into i_new from public.reg_items where canonical_url = new_url;
  if not exists (select 1 from public.reg_items where id = i_old and status = 'superseded' and superseded_by = i_new and in_library)
     or not exists (select 1 from public.reg_items where id = i_new and status = 'detected' and supersedes = i_old and in_library
                      and effective_from = date '2027-01-01' and categories = '{employment}')
     or not exists (select 1 from public.reg_library_candidates where official_url = new_url and decision = 'approved' and item_id = i_new)
     or not exists (select 1 from public.reg_events where item_id = i_old and kind = 'superseded')
     or not exists (select 1 from public.reg_assessments where id = a and item_id = i_old and status = 'implemented')
     or exists (select 1 from public.reg_assessments where item_id = i_new) then
    raise exception 'REG SUPERSEDED TEST FAILED: R3';
  end if;
  passed := passed + 1;

  -- R4 Not in the Library: the old candidate is closed with the note and the new one waits for a person
  insert into public.reg_library_candidates (title, official_url, authority, doc_type, category, nations, relevance, evidence)
  values ('Old2', old_url || '-2', 'Test', 'guidance', 'employment', '{england}', 'r', 'e'),
         ('New2', new_url || '-2', 'Test', 'guidance', 'employment', '{england}', 'r', 'e');
  perform private.reg_replace_document(old_url || '-2', new_url || '-2', date '2027-01-01', 'Withdrawn');
  select decision || ' ' || decision_note into v from public.reg_library_candidates where official_url = old_url || '-2';
  if v is distinct from 'rejected Withdrawn' or exists (select 1 from public.reg_items where canonical_url = new_url || '-2')
     or not exists (select 1 from public.reg_library_candidates where official_url = new_url || '-2' and decision is null) then
    raise exception 'REG SUPERSEDED TEST FAILED: R4 %', v;
  end if;
  passed := passed + 1;
  raise exception 'REG SUPERSEDED TESTS PASSED (%/4)', passed;
end
$t$;
