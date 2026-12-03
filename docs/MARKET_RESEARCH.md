# Market Research

_Last updated: 01/12/2026 · Status: Phase 0 desk research · Owner: Taventra Hub product_

## 1. Method and evidence standard

This is **desk research only**. No customer interviews, surveys or pilot data exist yet.

Every claim below is tagged:

| Tag | Meaning |
|---|---|
| **[V]** | Verified from an official or primary source (government, regulator, vendor's own published page). |
| **[S]** | Secondary source (review sites, trade press, aggregators, competitor-written buyer guides). Directionally useful, may be outdated or biased. |
| **[A]** | Assumption or hypothesis. Must be validated with customers before it drives significant investment. |

Review-site evidence (Capterra, G2, GetApp, Trustpilot) is based on small samples for most UK hospitality tools and must not be treated as statistically representative.

**Gap in this research:** customer interviews. Before Phase 3 build begins, we recommend 8–12 structured conversations with UK operators (2–3 each of café, restaurant, pub, small hotel/B&B, multi-site). See §6.

## 2. UK market context

### 2.1 Labour pressure
- Accommodation and food service vacancies fell sharply through 2025 (c. 19% lower year-on-year in Mar–May 2025; c. 74,000 in Sept 2025). **[S]** (ONS figures as reported by Morning Advertiser, RSM, Caterer & Licensee.)
- UKHospitality attributes significant job losses to the April 2025 employer National Insurance increase and warned of further losses after the subsequent Budget. **[S]** (trade-body position, not neutral).
- A Pineapple/Sona report (Sept 2025) put team turnover at c. 67%, down from 75%, with management gaps a key driver. **[S]** (vendor-commissioned).

**Implication [A]:** Operators are cutting labour cost and running leaner teams. Tools that reduce manager admin time and make new/temporary starters productive faster have a clear value story. Tools that add admin burden will be rejected. Price sensitivity is high.

### 2.2 Workforce diversity and language
- ONS (2016–18 data) found accommodation and food & drink had a higher share of non-British workers than tourism overall (16%). **[V]** (ONS, dated).
- GLA payroll analysis: non-UK nationals held around three in five hospitality employments among London residents (Dec 2024); hospitality has growing shares of rest-of-world workers (June 2026). **[V]** (London only).

**Implication [A]:** Multilingual SOPs and training are a genuine need, strongest in London and larger groups. English-first with a translation-ready architecture is the right MVP call; paid machine translation should wait for evidence of willingness to pay.

### 2.3 Regulation that shapes the product
- **Food safety management:** Businesses must operate a documented food safety management system based on HACCP principles. The FSA's free *Safer Food, Better Business* (SFBB) pack is a common paper option, but businesses are not penalised for using another documented system. **[V]** (FSA / local authority pages).
- **Food Hygiene Rating Scheme:** Councils state that correctly implemented documented systems and appropriate records are a major factor in achieving a high rating. **[V]** (council guidance).
- **Digital records:** FSA-published feasibility studies (Checkit; KitchenLogs/Harrow) found digital records could serve as the audit trail, and EHOs found them clear. These are pilots, not FSA policy. **[V]** Since July 2021 councils may re-assess remotely where non-compliance concerns documentation. **[V]**
- **Allergens:** 14 regulated allergens. PPDS ("Natasha's Law", since 01/10/2021) requires name and full ingredients list with allergens emphasised on prepacked-for-direct-sale food. **[V]** FSA published new best-practice guidance on allergen information for non-prepacked food on 05/03/2025. **[V]** (detail of requirements to be reviewed before Phase 5).
- **Data protection:** UK GDPR and Data Protection Act 2018 apply to employee data (training records, documents, possibly right-to-work evidence). **[V]**

**Implication:** Taventra Hub can credibly support record-keeping and evidence, but must **never** claim to guarantee compliance or food safety, and must never auto-certify a dish as allergen-safe. One competitor (Trail) explicitly positions itself as "not a food safety management system" but a tool alongside one **[V]** — a sensible, defensible stance we should mirror.

## 3. Problem investigation (the 16 market problems)

Confidence = how strongly current evidence supports the problem as a buying trigger.

| # | Problem | Evidence | Confidence | Notes |
|---|---|---|---|---|
| 1 | Fragmented software | Competitors market "one platform" heavily (Fourth, MAPAL suites, SafetyCulture adding training) **[S]** | Medium | Vendors are consolidating, which validates the problem but also means it is contested. |
| 2 | Poor integration | Reviews cite missing integrations as a con (SafetyCulture) **[S]** | Medium | Integrations are expensive; for SMBs, *fewer tools* may matter more than *connected tools* **[A]**. |
| 3 | Difficult onboarding | High turnover (§2.1) **[S]** | High | Every new starter repeats onboarding. |
| 4 | Inconsistent training | MAPAL and SafetyCulture both sell training aimed at brand consistency **[S]** | High | Standard demand; LMS market is crowded. |
| 5 | Staff knowledge gaps | Inferred from turnover + allergen regulation **[A]** | Medium | Validate in interviews. |
| 6 | SOP version control | Few SMB tools emphasise approval + acknowledgement **[A]** | Medium | Larger suites have document features; SMB gap unverified. |
| 7 | Allergen/recipe change management | Fourth auto-updates recipe allergens when ingredients change **[V]**; Kafoodle, Nutritics, Apicbase, Paddl serve allergens **[S]** | High (problem) / Contested (solution) | The *staff notification + acknowledgement* loop after a change is the less-served part **[A]**. |
| 8 | Food safety documentation | FSA/FHRS emphasis on records **[V]**; many apps (Trail, FoodDocs, Hubl, Paddl, Checkit) **[S]** | High | Core demand but a **standard expectation**, not a differentiator. |
| 9 | Daily accountability | Trail's site score model **[V]** | High | Standard. |
| 10 | Shift handover | No strong dedicated SMB product found in research **[A]** | Medium | Plausible gap; often WhatsApp/paper today **[A]**. Validate. |
| 11 | Management visibility | Fourth/MAPAL analytics; Trail reporting cons in old reviews **[S]** | High | Opportunity is *actionable* visibility, not more charts **[A]**. |
| 12 | Stock and waste | Fourth, Toast, MAPAL (Inpulse) offer inventory **[S]** | High problem / crowded | Defer; POS-linked tools have a structural advantage. |
| 13 | Cost/admin pressure | NI rise, job losses **[S]** | High | Pricing must work for single-site independents. |
| 14 | Digital accessibility for small businesses | SafetyCulture per-seat pricing criticised as high for small businesses (G2, 23 reviews) **[S]**; Trail per-site price may suit small teams poorly per one review **[S]** | Medium–High | Pricing model is a real lever. |
| 15 | Offline mobile working | Trail recently added offline to its web app; offline completions may count as missed if not synced before scoring **[V]**; SafetyCulture inspections work offline **[V]** | Medium | **Standard expectation** for serious tools; must be done correctly. |
| 16 | Multilingual support | §2.2 **[V]**; SafetyCulture Training advertises AI translation into 100+ languages **[V]** | Medium | Competitors already offer it; ours must be cost-controlled. |

## 4. Customer segments (hypotheses)

| Segment | Likely buyer | Likely pain | Willingness to pay [A] |
|---|---|---|---|
| Independent café/coffee shop (1 site, 3–12 staff) | Owner-operator | Opening/closing, cleaning, temps, new-starter training | Low (£20–50/site/month) |
| Independent restaurant (1–2 sites) | Owner / GM / Head chef | Allergens, food safety records, handovers, kitchen SOPs | Low–medium |
| Pub (single or small group) | Licensee / area manager | Cellar & opening checks, cleaning, staff turnover | Low–medium |
| Small hotel / B&B | Owner / GM | Multi-department coordination, breakfast food safety, maintenance | Medium |
| Multi-site group (3–30 sites) | Ops director | Consistency, visibility, SOP rollout, audit proof | Medium–high, but long sales cycles and expects integrations |

**Recommended beachhead [A]:** independent and small-group (1–5 site) restaurants, cafés and pubs. They are under-served by enterprise suites (Fourth/MAPAL suit 20+ sites per one buyer guide **[S]**), price-sensitive towards per-seat tools, and reachable without enterprise sales. Hotels come next because they need more modules.

## 5. Key conclusions

1. Checklists, temperature logs, photo evidence, task assignment and offline completion are **table stakes**. Taventra Hub must do them well, but they will not win customers on their own.
2. The defensible opportunity is the **closed loop**: change → approval → targeted notification → training/acknowledgement → proof, across SOPs, allergens and food safety, packaged for small operators at site-based pricing.
3. A **manager action list** that replaces dashboards with prioritised, clickable actions is a plausible differentiator but must be validated; Trail's site scores already cover part of this.
4. Pricing structure (site-based, unlimited staff, modular) is likely as important as features for the beachhead.
5. Legal positioning must be conservative on food safety and allergens.

## 6. Validation plan (no cost)

- 8–12 operator interviews using a script on: current tools, a typical day, last SOP/menu change, last EHO visit, handover practice, what they pay today.
- Clickable prototype test of the Manager Action Centre and the SOP-change loop with 3–5 operators before Phase 6 build.
- Record findings in `docs/research/interviews/` (anonymised; no personal data in the repo).

## Sources

- ONS / trade press on vacancies and job losses: [Morning Advertiser (Jun 2025)](https://www.morningadvertiser.co.uk/Article/2025/06/10/hospitality-job-vacancies-fall-and-job-losses-continue), [Morning Advertiser (Oct 2025)](https://www.morningadvertiser.co.uk/Article/2025/10/15/staffing-levels-and-wages-in-hospitality-sector-rise), [RSM](https://www.rsmuk.com/news/employment-in-hospitality-sector-continues-to-shrink), [Caterer & Licensee](https://catererlicensee.com/uk-labour-market-softens-as-hospitality-sector-faces-workforce-challenges/), [Employment Hero](https://employmenthero.com/uk/news/hospitality-sector-faces-labour-crisis/), [Craft Guild of Chefs – turnover report](https://craftguildofchefs.org/news/report-finds-hospitality-staff-turnover-drops-almost-10)
- Workforce nationality: [ONS – migrant labour in tourism (2019)](https://www.ons.gov.uk/peoplepopulationandcommunity/populationandmigration/internationalmigration/articles/migrantlabourforcewithinthetourismindustry/august2019), [GLA PAYE employments (Jun 2026)](https://data.london.gov.uk/download/e70km/wlt/PAYE%20employments%20June%202026%201.html)
- Food safety regulation: [FSA – managing food safety](https://www.food.gov.uk/business-guidance/managing-food-safety), [Torbay – FSMS](https://www.torbay.gov.uk/business/food-safety/fsms), [East Devon – FHRS checklist](https://eastdevon.gov.uk/environmental-health-and-wellbeing/food-hygiene-safety/food-hygiene-rating-scheme/checklist-for-businesses-to-improve-your-score), [FSA – Checkit feasibility study](https://food.gov.uk/sites/default/files/media/document/checkitfeasibilitystudyreport.pdf), [FSA – KitchenLogs/Harrow study](https://www.food.gov.uk/sites/default/files/media/document/kitchenlogs-and-harrow-council-feasibility-study-report.pdf)
- Allergens: [GOV.UK – PPDS changes for restaurants, cafés and pubs](https://www.gov.uk/government/publications/prepacked-for-direct-sale-ppds-allergen-labelling-changes-for-restaurants-cafes-and-pubs/prepacked-for-direct-sale-ppds-allergen-labelling-changes-for-restaurants-cafes-and-pubs), [GOV.UK – allergen technical guidance](https://www.gov.uk/government/publications/food-allergen-labelling-and-information-requirements-technical-guidance/food-allergen-labelling-and-information-requirements-technical-guidance), [FSA – PPDS](https://www.food.gov.uk/ppds), [RBKC – allergens and labelling](https://www.rbkc.gov.uk/business-and-enterprise/regulation/food-safety/allergens-and-labelling)
- Competitor evidence: see [COMPETITOR_ANALYSIS.md](./COMPETITOR_ANALYSIS.md).
