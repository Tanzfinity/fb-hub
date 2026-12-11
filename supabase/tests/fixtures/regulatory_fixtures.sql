-- Taventra Hub · Regulatory Intelligence browser fixtures (R1).
-- LOCAL HARNESS OR A DEVELOPMENT PROJECT ONLY. NEVER APPLY TO LIVE. Every row is simulated = true, and the
-- text is placeholder wording written for testing, not official text.
-- Adds platform rows only (sources, items, versions, sections, verifications), so any business with
-- Regulatory Intelligence switched on sees a filled Feed and Library. Safe to run twice.
do $f$
declare
  cats text[] := array['food_safety', 'health_safety', 'fire_safety', 'employment', 'licensing', 'environment',
                       'data_protection', 'accessibility', 'consumer', 'industry_guidance', 'other'];
  c text;
  n int := 0;
  src uuid;
  itm uuid;
  ver uuid;
  admin uuid := (select user_id from private.platform_admins order by user_id limit 1);
begin
  insert into public.reg_sources (key, authority, name, homepage_url, feed_url, method, jurisdictions, categories,
                                  status, enabled, last_success_at, simulated)
  values ('fixture-feed', 'Fixture authority', 'Fixture feed', 'https://www.gov.uk/', 'https://www.gov.uk/fixture.atom',
          'atom', '{}', cats, 'working', true, now() - interval '2 hours', true)
  on conflict (key) do update set status = 'working', last_success_at = excluded.last_success_at
  returning id into src;

  foreach c in array cats loop
    n := n + 1;
    insert into public.reg_items (canonical_url, title, authority, doc_type, jurisdictions, categories, status,
                                  in_library, first_seen_at, simulated)
    values ('https://www.gov.uk/guidance/fixture-' || c, 'Fixture guidance for ' || replace(c, '_', ' '),
            'Fixture authority', case when n % 3 = 0 then 'legislation' else 'guidance' end,
            case when n % 4 = 0 then '{scotland}'::text[] else '{}'::text[] end, array[c],
            case when n % 2 = 0 and admin is not null then 'verified' else 'awaiting_verification' end, n % 3 <> 1,
            now() - (n || ' days')::interval, true)
    on conflict (canonical_url) do nothing
    returning id into itm;
    continue when itm is null;
    insert into public.reg_item_versions (item_id, version_no, content_hash, change_kind, retrieved_at)
    values (itm, 1, md5('fixture-' || c), 'new', now() - (n || ' days')::interval) returning id into ver;
    insert into public.reg_version_sections (version_id, ord, anchor, heading, body)
    values (ver, 0, 'summary', 'Summary', 'Placeholder summary for testing. Not official text.'),
           (ver, 1, 'what-to-do', 'What to do', 'Placeholder steps for testing. <script>alert(1)</script> stays text.');
    update public.reg_items set current_version_id = ver where id = itm;
    insert into public.reg_sightings (item_id, source_id, entry_url, seen_at)
    values (itm, src, 'https://www.gov.uk/guidance/fixture-' || c, now() - (n || ' days')::interval);
    -- A verification needs a real verifier; without a platform admin the item stays unverified.
    if n % 2 = 0 and admin is not null then
      insert into public.reg_verifications (version_id, verifier, decision, facts, notes)
      values (ver, admin, 'verified', '{}', 'Fixture verification');
    end if;
  end loop;
end
$f$;
