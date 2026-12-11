# Regulatory Intelligence: official sources

The feeds the monitor checks (spec §8). Seeded switched off by `20261213003600_reg_sources_seed.sql` and, for the second batch,
`20261213004000_reg_sources_seed_batch2.sql`; a platform
admin runs **Test now** in Console → Regulatory and switches on the sources that pass. [V] = checked on 11/12/2026
with the monitor's own user agent (`TaventraHub-RegulatoryMonitor/1.0`).

Second batch on live (11/12/2026): Test now passed for `defra-govuk` (6 of 20 entries kept) and `govwales-announcements` (1 of 100 kept), with no errors; the owner switched both on.

## How the feeds were chosen

- Most regulators do not publish a feed on their own site (hse.gov.uk, ico.org.uk, acas.org.uk,
  equalityhumanrights.com and foodstandards.gov.scot advertise none [V]). All of them publish on GOV.UK, and every GOV.UK
  organisation page has an Atom feed. food.gov.uk itself links to the FSA's GOV.UK feed [V].
- GOV.UK organisation feeds carry everything a body publishes: annual reports, appointments, statistics, pesticides,
  permit notices. The monitor keeps only entries that match a hospitality keyword rule and drops titles starting
  "Corporate report:", "Official statistics:", "Transparency data:", "Research:", "Correspondence:" and similar.
  Measured on 11/12/2026 [V] (20 entries each), the filter kept: FSA 5, HSE 3, ICO 5, Acas 1, EHRC 3, CMA 2, DBT 1
  (before the corporate-title rule, so a little fewer now).
- The GOV.UK search API was tried for busy departments (HMRC, Home Office, DEFRA, Environment Agency): even limited to
  guidance and regulation, results were high-volume and mostly unrelated, and ordering by date ignores relevance [V].
  Those departments' key documents (section 182 licensing guidance, fire risk assessment guides, minimum wage rates)
  go in the Library instead, where each one is re-checked every 7 days.
- legislation.gov.uk publishes Atom feeds of new legislation by type [V]. Each holds the latest 20 items (about one
  day for UK SIs), mostly unrelated to hospitality (3 of 20 matched on 11/12/2026), so the same keyword filter applies.

## Terms and robots

- GOV.UK and legislation.gov.uk content is under the Open Government Licence v3.0 (footer of both sites [V]);
  the licence asks for an attribution statement ("Contains public sector information licensed under the Open
  Government Licence v3.0"), confirmed on nationalarchives.gov.uk on 11/12/2026 [V], which Task 18 adds to the
  Library screens and records in the compliance checklist. gov.wales's copyright statement and foodstandards.gov.scot's
  copyright page both point to the same licence [V].
- GOV.UK robots.txt allows the feeds and the content API [V]. legislation.gov.uk robots.txt sets `Crawl-delay: 5` [V];
  the monitor waits five seconds between requests to that host.
- The monitor reads public pages only, identifies itself in the user agent, checks a source at most every 6 or 12
  hours, and backs off after failures (1 h, 4 h, 12 h, then 24 h); 401, 403, 451 or a robots refusal blocks the
  source until an admin looks at it.

## Sources

| Key | Authority | Feed (as published) | Method | Nations | Categories | Every | Test fetch [V] 11/12/2026 |
|---|---|---|---|---|---|---|---|
| fsa-govuk | Food Standards Agency | https://www.gov.uk/government/organisations/food-standards-agency.atom | atom | E, W, NI | food safety | 6 h | 200, Atom, 20 entries |
| hse-govuk | Health and Safety Executive | https://www.gov.uk/government/organisations/health-and-safety-executive.atom | atom | E, W, S | health & safety | 6 h | 200, Atom, 20 entries |
| ico-govuk | Information Commissioner's Office | https://www.gov.uk/government/organisations/information-commissioner-s-office.atom | atom | UK | data protection | 12 h | 200, Atom, 20 entries |
| acas-govuk | Acas | https://www.gov.uk/government/organisations/acas.atom | atom | E, W, S | employment | 12 h | 200, Atom, 20 entries |
| ehrc-govuk | Equality and Human Rights Commission | https://www.gov.uk/government/organisations/equality-and-human-rights-commission.atom | atom | E, W, S | accessibility | 12 h | 200, Atom, 20 entries |
| cma-govuk | Competition and Markets Authority | https://www.gov.uk/government/organisations/competition-and-markets-authority.atom | atom | UK | consumer | 12 h | 200, Atom, 20 entries |
| dbt-govuk | Department for Business and Trade | https://www.gov.uk/government/organisations/department-for-business-and-trade.atom | atom | UK | employment, consumer | 6 h | 200, Atom, 20 entries |
| legislation-uksi | legislation.gov.uk | https://www.legislation.gov.uk/new/uksi/data.feed | legislation_feed | UK (title or extent decides) | by keyword | 6 h | 200, Atom, 20 entries |
| legislation-ssi | legislation.gov.uk | https://www.legislation.gov.uk/new/ssi/data.feed | legislation_feed | S | by keyword | 12 h | 200, Atom, 20 entries |
| legislation-wsi | legislation.gov.uk | https://www.legislation.gov.uk/new/wsi/data.feed | legislation_feed | W | by keyword | 12 h | 200, Atom, 20 entries |
| legislation-nisr | legislation.gov.uk | https://www.legislation.gov.uk/new/nisr/data.feed | legislation_feed | NI | by keyword | 12 h | 200, Atom, 20 entries |
| defra-govuk (second batch) | Department for Environment, Food & Rural Affairs | https://www.gov.uk/government/organisations/department-for-environment-food-rural-affairs.atom | atom | E | environment | 12 h | 200, Atom, 20 entries; filter kept 6 (3 packaging EPR) |
| govwales-announcements (second batch) | Welsh Government | https://www.gov.wales/announcements/rss | rss | W | by keyword | 12 h | 200, RSS, 100 items; filter kept 1 |

Nations follow each body's remit: the FSA covers England, Wales and Northern Ireland (Scotland has Food Standards
Scotland); HSE, Acas and EHRC cover Great Britain [A, confirm at Test now]. For legislation, the classifier takes the
nation named in the title ("(England)"), else the stated extent, else the source's nations.

## Left out, with the reason

| Candidate | Why it is out |
|---|---|
| Home Office, MHCLG, HMRC, Office for Product Safety and Standards (GOV.UK feeds) | 0 of 20 entries matched a hospitality rule on 11/12/2026 [V]; their key documents are Library items |
| Environment Agency (GOV.UK feed) | Re-measured 11/12/2026: 12 of 20 entries matched, almost all permit application notices, not duties for a hospitality business [V] |
| Office for Product Safety and Standards (GOV.UK feed) | Re-measured 11/12/2026: 0 of 20 matched [V] |
| GOV.UK search API per department | Too broad, see above [V] |
| Food Standards Scotland, HSENI, Scottish Government | No feed on 11/12/2026 [V]: none advertised on their pages, the usual feed addresses return 404, and Food Standards Scotland has no GOV.UK organisation feed. Page watch keeps every link on a page without the hospitality filter, so it would flood the review queue; their key documents are Library items instead (CookSafe, the Scottish and Northern Ireland regulations), re-checked every 7 days |
