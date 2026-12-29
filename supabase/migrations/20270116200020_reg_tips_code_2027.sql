-- Taventra Hub · Regulatory Intelligence: the revised tips code replaces the 2024 one (owner, 29/12/2026).
-- [V] 29/12/2026: GOV.UK withdrew "Distributing tips fairly: statutory code of practice" on 23/12/2026 and
--     published the revised code on 22/12/2026, in effect from 01/01/2027.
--
-- private.reg_replace_document() is how a Library document is replaced:
--   * the old one is in the Library → the new one joins it, not yet confirmed (status detected, so the
--     monitor fetches it and a platform admin confirms it), and the old one becomes 'superseded' with a link
--     each way. It leaves the Library list but is kept.
--   * the old one was never approved → its candidate is closed with the note and the new one waits for a
--     platform admin like any other.
-- What a business wrote about the old one (assessments, obligations, notes) is not touched or copied: the
-- new code says different things, so it needs its own look.
-- Test: supabase/tests/reg_superseded_test.sql.
create function private.reg_replace_document(p_old_url text, p_new_url text, p_effective date, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.reg_library_candidates;
  v_old public.reg_items;
  v_new uuid;
begin
  select * into c from public.reg_library_candidates where official_url = p_new_url for update;
  if c.id is null then
    raise exception 'candidate_not_found' using errcode = 'P0001';
  end if;
  select * into v_old from public.reg_items where canonical_url = p_old_url and in_library for update;
  if v_old.id is null then
    update public.reg_library_candidates
    set decision = 'rejected', decision_note = p_note, decided_at = now()
    where official_url = p_old_url and decision is null;
    return null;
  end if;

  insert into public.reg_items (canonical_url, title, authority, doc_type, jurisdictions, categories, effective_from,
                                in_library, library_added_at, supersedes)
  values (c.official_url, c.title, c.authority, c.doc_type, c.nations, array[c.category], p_effective,
          true, now(), v_old.id)
  on conflict (canonical_url) do update
    set in_library = true, library_added_at = coalesce(public.reg_items.library_added_at, now()), supersedes = excluded.supersedes,
        effective_from = coalesce(public.reg_items.effective_from, excluded.effective_from), updated_at = now()
  returning id into v_new;
  -- The monitor may have marked it withdrawn already: that stays, it is what the source says.
  update public.reg_items
  set superseded_by = v_new, status = case when status = 'withdrawn' then status else 'superseded' end, updated_at = now()
  where id = v_old.id;
  update public.reg_library_candidates
  set decision = 'approved', decision_note = p_note, decided_at = now(), item_id = v_new
  where id = c.id and decision is null;
  insert into public.reg_events (item_id, kind, detail) values
    (v_new, 'library_added', jsonb_build_object('candidate', c.id, 'supersedes', v_old.id)),
    (v_old.id, 'superseded', jsonb_build_object('superseded_by', v_new, 'note', p_note));
  return v_new;
end;
$$;
revoke all on function private.reg_replace_document(text, text, date, text) from public, anon, authenticated;
comment on function private.reg_replace_document(text, text, date, text) is
  'Replaces a Library document with a newer candidate; businesses'' own assessments of the old one are kept. Migrations only.';

insert into public.reg_library_candidates (title, official_url, authority, doc_type, category, nations, relevance, evidence)
values (
  'Fair and transparent distribution of tips: revised statutory code of practice',
  'https://www.gov.uk/government/publications/fair-and-transparent-distribution-of-tips-revised-statutory-code-of-practice',
  'Department for Business, Innovation, Science and Trade', 'guidance', 'employment', array['england', 'wales', 'scotland'],
  'The code employers must have regard to when sharing tips, service charges and gratuities, in effect from 01/01/2027. It replaces the 2024 code: check your written tipping policy against it.',
  '[V] 29/12/2026: GOV.UK, published 22/12/2026; in effect 01/01/2027; applies to England, Scotland and Wales; made under the Code of Practice (Fair and Transparent Distribution of Tips) Regulations 2026. The 2024 code was withdrawn on 23/12/2026.')
on conflict (official_url) do nothing;

select private.reg_replace_document(
  'https://www.gov.uk/government/publications/distributing-tips-fairly-statutory-code-of-practice',
  'https://www.gov.uk/government/publications/fair-and-transparent-distribution-of-tips-revised-statutory-code-of-practice',
  date '2027-01-01',
  'GOV.UK withdrew the 2024 tips code on 23/12/2026. The revised code is in effect from 01/01/2027.');
