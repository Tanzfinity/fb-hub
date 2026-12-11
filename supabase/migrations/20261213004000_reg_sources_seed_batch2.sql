-- Regulatory Intelligence: second batch of official sources (docs/regulatory/sources.md).
-- Both start switched off and not checked: a platform admin runs "Test now" in the Console and
-- switches on the ones that pass. Feed addresses were test-fetched on 11/12/2026 [V]; the monitor
-- keeps only entries that match a hospitality keyword rule.

insert into public.reg_sources (key, authority, name, homepage_url, feed_url, method, jurisdictions, categories,
                                check_interval, terms_note)
values
  ('defra-govuk', 'Department for Environment, Food & Rural Affairs',
   'Department for Environment, Food & Rural Affairs: GOV.UK updates',
   'https://www.gov.uk/government/organisations/department-for-environment-food-rural-affairs',
   'https://www.gov.uk/government/organisations/department-for-environment-food-rural-affairs.atom',
   'atom', array['england'], array['environment'], interval '12 hours',
   'GOV.UK organisation feed. Open Government Licence v3.0; GOV.UK robots.txt allows feeds. On 11/12/2026 the keyword filter kept 6 of 20 entries, 3 of them packaging EPR guidance. Checked 11/12/2026.'),
  ('govwales-announcements', 'Welsh Government', 'Welsh Government: announcements',
   'https://www.gov.wales', 'https://www.gov.wales/announcements/rss',
   'rss', array['wales'], array[]::text[], interval '12 hours',
   'RSS feed advertised on gov.wales/announcements (100 items). gov.wales copyright statement points to the Open Government Licence v3.0; robots.txt disallows only search. On 11/12/2026 the keyword filter kept 1 of 100 entries. Checked 11/12/2026.')
on conflict (key) do nothing;
