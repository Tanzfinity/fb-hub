# AI Assistant: UK legal obligations and recommended disclosures (Taventra Hub, as of 05/12/2026)

Evidence tags: **[V]** = read on the primary source in this session; **[S]** = secondary source or search-engine summary only (primary not opened); **[A]** = assumption or inference from background knowledge, not verified in this session.

Research limits: the session's network blocked ico.org.uk, eur-lex.europa.eu, privacy.claude.com, artificialintelligenceact.eu, notion.com and slack.com, and legislation.gov.uk timed out for the commencement SI page. Points that depend on those sites are tagged [S] or [A] and listed under Gaps. They should be re-checked before the AI notice is published.

## 1. ICO guidance on AI and data protection (after DUAA 2025): transparency, lawful basis, accuracy, fairness, DPIA; generative AI consultation outcomes

### Takeaway
The ICO has not replaced its core "Guidance on AI and data protection" with a single new post-DUAA document. It has published its response to the 2024 generative AI consultation series and is developing a statutory AI/ADM code. It also ran an agentic AI call for evidence that closed on 20/11/2026. For a deployer such as Taventra Hub and its customer businesses, the normal UK GDPR duties apply: transparency, a lawful basis (usually legitimate interests), accuracy of outputs, controller/processor clarity, and a DPIA before the live LLM is switched on.

### Cited findings
- The ICO ran a five-part consultation series on generative AI in 2024. It covered the lawful basis for web scraping, purpose limitation, accuracy of training data and outputs, controllership across the supply chain, and engineering individual rights into models. The ICO published a consolidated response and committed to updating its guidance. [S] — [ICO response executive summary (search result; page not reachable)](https://cy.ico.org.uk/about-the-ico/what-we-do/our-work-on-artificial-intelligence/response-to-the-consultation-series-on-generative-ai/executive-summary/); [A&O Shearman summary](https://www.aoshearman.com/en/insights/ao-shearman-on-data/ico-publish-outcome-report-on-ai-consultation-series)
- On 08/10/2026 the ICO reported on its foundation-model supervision. It said ten developers, including Anthropic, had made or committed to changes on legitimate-interest assessments, transparency and information-rights mechanisms, and it set out positions on lawful basis, special category data and information rights. [S] — [PrivacyBuilt summary](https://privacybuilt.com/regulatory-pulse/uk-ico-foundation-model-supervision-agentic-ai-call-2026); [A&O Shearman](https://www.aoshearman.com/en/insights/ao-shearman-on-data/ico-launches-call-for-evidence-on-agentic-ai-and-publishes-report-on-generative-ai)
- The ICO's agentic AI call for evidence opened on 08/10/2026 and closed on 20/11/2026. It will feed into guidance, including the statutory code of practice on AI and automated decision-making. [S] — [Shattered.io](https://shattered.io/uk-ico-agentic-ai-call-for-evidence-2026/); [IR Global](https://irglobal.com/article/the-ico-turns-its-attention-to-agentic-ai/)
- The ICO's draft guidance on automated decision-making after DUAA was consulted on, closing in May 2026. Final guidance was expected in summer 2026; whether it has been published was not verified. [S] — [GDPR Local](https://gdprlocal.com/ico-artificial-intelligence-navigating-ai-compliance-and-governance/)
- Regulations requiring the ICO to prepare a statutory code on AI and ADM are reported as SI 2026/425, in force from 12/05/2026. The code itself is still in development. [S] — [VorpLabs](https://vorplabs.com/ai-regulatory-updates/united-kingdom); [Scaffold Digital](https://www.scaffold.digital/news/uk-ai-regulation-in-2026-whats-in-force-whats-coming-and-what-your-business-should-do)
- Background ICO positions, not re-verified in this session:
  - The ICO's "Guidance on AI and data protection" expects transparency about AI use, a documented lawful basis for each processing purpose, statistical accuracy and fairness, and DPIAs for AI processing likely to be high risk. [A]
  - "Innovative technology" (including AI) is on the ICO's list of criteria that, combined with another criterion, triggers a mandatory DPIA. [A]
  - Under Article 5(1)(d) the controller must take reasonable steps to correct inaccurate personal data. The ICO's generative AI response says outputs used to make decisions about people must be accurate enough for that purpose, and that users should be told about accuracy limits. [A]
- DUAA 2025 added "recognised legitimate interests" and other UK GDPR changes. Its data protection provisions were reported as fully in force during 2026 (dates vary between secondary sources). [S] — [Bratby Law, commencement](https://bratby.law/data-use-and-access-act-2025-commencement/); [Data Governance Atlas](https://datagovernanceatlas.uk/instruments/duaa2025/)

### Inferences
- **Roles.** [A]
  - The customer business is the controller of its SOPs, records and staff data in the Assistant. Taventra Hub is its processor.
  - Once the live LLM is on, Anthropic is Taventra Hub's sub-processor. Anthropic's DPA calls the API customer the controller and Anthropic the processor (see §3), so Taventra must pass this through as a sub-processor in its own DPA with customers.
- **Practice mode (now).** No personal data leaves the system. The Assistant only retrieves and templates answers over the business's own records, so it is just another processing feature inside the existing service. Transparency can be covered by a short in-product notice and a line in the privacy notice: what the Assistant does, that answers are retrieved and not AI-generated, that sources are shown, and that it makes no decisions. A DPIA is probably not mandatory, but a short screening record is good practice. [A]
- **Live mode.** Before a business switches it on, Taventra should complete (or give the customer the material for) a DPIA covering:
  - a new sub-processor
  - a transfer to the US (see §3)
  - staff names in prompts
  - the risk of inaccurate or hallucinated summaries
  - the retention of prompts and outputs at both Taventra and Anthropic
  - the switch for managers, with a spend limit
- **Lawful basis for live mode.** The customer's lawful basis is most likely legitimate interests (operational efficiency), with a legitimate interests assessment (LIA). Consent from staff would be inappropriate in an employment context because of the power imbalance. [A]
- **Data minimisation.** Pseudonymise or omit staff names in record summaries sent to the model where they are not needed, and keep HR & Pay data (special category or sensitive) out of model context entirely. [A] This fits the project rule that HR data is reached only through `hr_*` functions.

### Gaps
- ico.org.uk could not be fetched. The current wording of the ICO AI guidance, the generative AI response, the final ADM guidance and the status of the statutory code all need checking directly.
- The SI number 2026/425 and its date come only from secondary sources.

## 2. Automated decision-making: UK GDPR Articles 22A–22D (DUAA 2025 s.80)

### Takeaway
Section 80 of DUAA 2025 replaced Article 22 with Articles 22A–22D. These are fully in force from 05/02/2026 (SI 2026/82). They apply only to a **significant decision** (a legal or similarly significant effect) taken **solely by automated processing**, meaning with no meaningful human involvement. An assistant that answers questions, summarises records and drafts text, and makes no decisions about people, falls outside. It would come within scope if its outputs were used to decide, with no meaningful human involvement, about staff shifts, pay, discipline or hiring.

### Cited findings
- Under Article 22A(1)(a), a decision is "based solely on automated processing if there is no meaningful human involvement". Under Article 22A(1)(b), a significant decision is one that "produces a legal effect for the data subject" or "has a similarly significant effect for the data subject". [V] — [DUAA 2025 s.80, legislation.gov.uk](https://www.legislation.gov.uk/ukpga/2025/18/section/80)
- Article 22A(2): when deciding whether there is meaningful human involvement, "the extent to which the decision is reached by means of profiling" must be considered. [V] — [same](https://www.legislation.gov.uk/ukpga/2025/18/section/80)
- Article 22B: a significant decision based on special category data may not be taken based solely on automated processing unless there is explicit consent, or it is necessary for a contract or required or authorised by law and Art 9(2)(g) applies. [V] — [same](https://www.legislation.gov.uk/ukpga/2025/18/section/80)
- Article 22C: where significant decisions are taken solely by automated processing, the controller must have safeguards that:
  - provide the data subject with information about the decisions
  - enable them to make representations
  - enable them to obtain human intervention
  - enable them to contest the decisions

  [V] — [same](https://www.legislation.gov.uk/ukpga/2025/18/section/80)
- Commencement: s.80 was in force at Royal Assent (19/06/2025) for specified purposes, and "in force at 5.2.2026 in so far as not already in force" under S.I. 2026/82, reg. 2(j). legislation.gov.uk shows no outstanding effects. [V] — [same, annotations](https://www.legislation.gov.uk/ukpga/2025/18/section/80); consistent with [Licentium](https://www.licentium.io/post/uk-automated-decision-making-rules-under-data-use-and-access-act-2025-enter-force-february-2026) [S]
- The regime moved from a general prohibition to a safeguards model: solely automated significant decisions are permitted, outside special category data, if the Art 22C safeguards are in place. [S] — [Compliance Monitoring](https://compliancemonitoring.co.uk/insights/ai-governance/uk-gdpr-automated-decision-making-articles-22a-22d)
- Anthropic's Usage Policy separately treats employment uses as "high-risk": "candidate screening, hiring, promotion, pay or shift changes, and worker performance evaluation or discipline". These require meaningful review by a qualified person and disclosure to the affected individual (see §3). [V] — [Anthropic Usage Policy](https://www.anthropic.com/legal/aup)

### Inferences
- Taventra Hub's Assistant does not take decisions. It answers questions, summarises and drafts, and humans act. It therefore falls outside Articles 22A–22D. [A]
- That conclusion depends on product guardrails staying in place: [A]
  - The Assistant must not produce ranked recommendations about which staff to schedule, discipline or pay, or feed outputs automatically into rota, timesheet or HR actions.
  - Any future "suggest a rota" or "summarise this person's performance" feature should be designed and assessed separately.
  - "Pay or shift changes" are explicitly high-risk under Anthropic's policy, even with human review.
- The AI notice should say plainly: "The Assistant does not make decisions about people. It does not hire, schedule, pay, rate or discipline anyone. Managers remain responsible for every decision." [A]

### Gaps
- The text of SI 2026/82 itself could not be opened (timeout). The commencement date is taken from the legislation.gov.uk annotation on s.80, which is reliable.
- Final ICO ADM guidance after DUAA was not checked.

## 3. AI vendor terms flow-down: Anthropic Commercial Terms, DPA, retention, data location, Usage Policy, AI disclosure

### Takeaway
Under Anthropic's Commercial Terms, Anthropic may not train models on customer content. Customers own their outputs. Customers must tell their users that factual assertions in outputs should not be relied on without checking. Anthropic acts as processor under its DPA, which uses the ICO UK Addendum for transfers. Inference can only be pinned to "global" or "us", and at-rest workspace storage is US only, so there is no UK or EU residency option. Current docs say prompts and outputs are not retained by default except for "Covered Models", which need 30-day retention. Flagged content can be kept for up to 2 years. The Usage Policy (effective 12/11/2026) requires AI disclosure for consumer-facing chatbots, and human review plus disclosure for high-risk uses, which include employment.

### Cited findings
**Commercial Terms** — [anthropic.com/legal/commercial-terms](https://www.anthropic.com/legal/commercial-terms) (page shows effective 17/06/2025)
- "Anthropic may not train models on Customer Content from Services." (s.B) [V]
- "Anthropic hereby assigns to Customer its right, title and interest (if any) in and to Outputs." (s.B) [V]
- The customer must notify its users "that factual assertions in Outputs should not be relied upon" without independent checking (s.D.3). This is a **flow-down disclosure** Taventra must make to end users. [V]
- "Customer and its Users may only use the Services in compliance with these Terms", including incorporated policies such as the Usage Policy (s.D.2). The customer is responsible for all activity under its account (s.D.5). [V]
- Data is processed under the Anthropic DPA, which is incorporated by reference (s.C). [V]
- The Commercial Terms say nothing about disclosing AI interaction. That requirement sits in the Usage Policy. [V]

**Data Processing Addendum** — [anthropic.com/legal/data-processing-addendum](https://www.anthropic.com/legal/data-processing-addendum) (effective 24/02/2025)
- "Customer is the controller and Anthropic is Customer's processor." (B.1) [V]
- Anthropic processes customer personal data only to provide or maintain the Services and on documented instructions (B.2). The DPA says nothing explicit about training; the no-training term is in the Commercial Terms. [V]
- Sub-processors are listed in Schedule 4, with general authorisation. The customer can object within 15 days of notice (C.1, C.3). [V]
- UK transfers use the ICO "template addendum, version B.1.0" alongside the EU SCCs (Schedule 3, Part B). [V]
- On termination, Anthropic returns data on request and deletes it within 30 days, subject to legal requirements, dispute resolution and combating harmful use (H.1). [V]
- Personal data breaches are notified "without undue delay, but in any event within 48 hours" (G.1). [V]
- The DPA does not name storage or processing regions. [V]

**Retention** — [API and data retention (platform docs)](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention)
- "Retained data is never used for model training without your express permission." [V]
- "Conversation content (your prompts and Claude's outputs) is not retained by default; the exception is Covered Models, which require 30-day retention." Covered Models are listed as Claude Fable 5.x and Mythos 5.x. [V]
- Legacy zero data retention (ZDR) means no storage of prompts or responses at rest after the response is returned. It is available by request to Anthropic sales and enabled per organisation. [V]
- ZDR does not cover the Console/playground, the Batch API (29-day retention), the Files API, code execution (up to 30 days) or the MCP connector. [V]
- "If a chat or session is flagged, Anthropic may retain inputs and outputs for up to 2 years", even under ZDR. Data may also be retained where the law requires it. [V]
- Conflict: the brief assumed a "default 30 days" retention. The current platform doc says no default retention of conversation content for non-Covered Models. Anthropic's separate commercial retention article (privacy.claude.com) could not be fetched to reconcile the two. [V]/[gap]

**Data location** — [Data residency (platform docs)](https://platform.claude.com/docs/en/manage-claude/data-residency)
- `inference_geo` is either `"global"` (default: "may run in any available geography") or `"us"`, which is priced at 1.1x for Claude 4.6+ models. [V]
- "Workspace geo: Only `"us"` is currently available." Workspace geo controls where data is stored at rest. [V]
- There is no UK or EU option. [V]

**Usage Policy** — [anthropic.com/legal/aup](https://www.anthropic.com/legal/aup) (effective 12/11/2026)
- Consumer-facing chatbots or agents must tell users they are talking to AI and not a human, at least at the start of each session or in the interface. They do not have to name Anthropic or Claude. [V]
- High-risk AI recommendations need meaningful review by a qualified person before they reach the individual or are used in a decision. Affected individuals "must be clearly told that AI was used to produce it". [V]
- High-risk domains include employment: "candidate screening, hiring, promotion, pay or shift changes, and worker performance evaluation or discipline". [V]
- Builders are responsible for ensuring that agents they build comply, including actions taken through tools. [V]
- The policy contains nothing specific on food or allergens. [V]

### Inferences
- **Flow-downs Taventra should put in its customer terms and AI notice.** [A]
  1. Users must use the Assistant in line with an acceptable-use clause that mirrors Anthropic's Usage Policy (Taventra is liable for its users' compliance).
  2. A clear statement that answers can be wrong and must be checked against the source records. Commercial Terms D.3 requires this.
  3. A disclosure that the Assistant is AI, shown in the interface. Taventra users are business staff, not consumers, so the consumer chatbot rule may not strictly apply, but meeting it costs nothing.
  4. A ban on using the Assistant for employment decisions or high-risk recommendations.
- **Privacy notice and sub-processor list for live mode.** [A]
  - Name Anthropic, PBC as a sub-processor.
  - State that processing may take place in the US (and, with `global`, in other geographies).
  - Name the transfer mechanism (ICO UK Addendum to EU SCCs, per the Anthropic DPA).
  - Give retention: Taventra's own log retention, plus Anthropic's — none by default for non-Covered Models (or ZDR if obtained), and up to 2 years for flagged content.
  - Set `inference_geo: "us"` (1.1x price) if a single, predictable transfer destination is wanted. "global" means processing may happen in unspecified countries, which is harder to describe in a transfer risk assessment.
- **Model choice.** Avoid Covered Models (Fable or Mythos) unless 30-day retention is accepted and disclosed. [A]
- **Prompt design.** Keep HR & Pay and allergen-approval data out of prompts. Avoid the Batch and Files APIs if a "not retained" statement is to be made. [A]

### Gaps
- privacy.claude.com (commercial retention article) and trust.anthropic.com could not be reached.
- The sub-processor list was not reviewed.
- Whether Anthropic is certified under the UK Extension to the EU-US Data Privacy Framework (UK-US "data bridge") was not checked. That would be an alternative transfer route.

## 4. EU AI Act: relevance to a UK-only provider; Article 50 timing; digital omnibus

### Takeaway
Article 50 transparency duties apply from 02/08/2026 and were **not** delayed by the AI digital omnibus. The omnibus gives a grace period to 02/12/2026 only for machine-readable marking (Art 50(2)) on systems already on the market, and it defers the high-risk rules to 2027–28. The AI Act applies to providers and deployers outside the EU only where they place systems on the EU market or the output is used in the EU. A Taventra Hub sold and used only in the UK is very likely out of scope. Following Article 50(1) anyway (tell people they are dealing with AI) is cheap and aligns with Anthropic's policy.

### Cited findings
- Article 50 transparency obligations apply from 02/08/2026: chatbot disclosure, machine-readable marking of synthetic content, emotion-recognition notices and deepfake disclosure. [S] — [Ali Najafzadeh blog](https://alinajafzadeh.at/blog/eu-ai-act-article-50-transparency-august-2026.html); [Datafloq](https://datafloq.com/eu-ai-act-why-the-delay-headlines-mislead-companies-running-ai-tools); [AI Narrative Observatory](https://observatory.cooperate.social/ai/explainers/ai-act-transparency-obligations)
- The Commission's transparency FAQ says the omnibus "envisages" grandfathering for Art 50(2) marking. If adopted, existing providers would have until 02/12/2026. [S] — [Commission FAQ, Article 50 (search summary)](https://digital-strategy.ec.europa.eu/en/faqs/transparency-obligations-under-article-50-ai-act); [Commission code of practice FAQ](https://digital-strategy.ec.europa.eu/en/faqs/signing-code-practice-transparency-ai-generated-content)
- The legislative drafts disagreed on the length of the Art 50(2) transitional period: [S]
  - The Council text of 13/05/2026 proposed 4 months, ending 02/12/2026 ([Council ST 9247/26](https://data.consilium.europa.eu/doc/document/ST-9247-2026-INIT/en/pdf)).
  - The Council text of March 2026 proposed 6 months ([Council WK 3257/2026](https://data.consilium.europa.eu/doc/document/WK-3257-2026-INIT/en/pdf)).
  - Parliament amendments proposed 3 or 6 months ([EP texts adopted 26/03/2026](https://www.europarl.europa.eu/doceo/document/TA-10-2026-0098_EN.html)).
- The omnibus defers high-risk obligations: Annex III to 02/12/2027 and Annex I to 02/08/2028. [S] — [Praxikon](https://www.praxikon.com/en/posts/digital-omnibus-high-risk-postponement-december-2027); [RapidAct](https://rapidact.eu/answers/digital-omnibus-ai-act-delay)
- Adoption status is unclear. One secondary source says the omnibus entered into force on 27/07/2026 as Regulation (EU) 2026/1744. Others describe it as a political agreement pending adoption. No Official Journal citation was confirmed. [S] — [Elevate Consult](https://elevateconsult.com/insights/digital-omnibus-ai-act/); [Dastra](https://www.dastra.eu/en/blog/simpler-safer-stricter-where-it-counts-inside-the-eu-ai-omnibus-deal/60025)
- Territorial scope (background, not re-verified because eur-lex was blocked):
  - Art 2(1) covers providers placing AI systems on the market or putting them into service in the Union, wherever established.
  - It covers deployers established or located in the Union.
  - It covers providers and deployers in third countries where the system's output is used in the Union.

  [A]
- Article 50(1) (background): providers must design AI systems intended to interact directly with natural persons so that people are informed they are interacting with AI, unless this is obvious to a reasonably well-informed person. Art 50(2) requires machine-readable marking of synthetic text, audio, image and video outputs. The marking duty does not apply to systems that perform an assistive function for standard editing or do not substantially alter the input data. [A]

### Inferences
- **Out of scope, very likely.** A UK provider whose system is offered only to UK businesses, used only in the UK, and whose outputs are not used in the EU is very likely outside the AI Act. [A]
- **Watch points:** [A]
  - A customer with sites in Ireland or the EU.
  - EU-based staff or users.
  - Marketing to EU businesses.

  Any of these could bring Taventra in as a provider, and the customer in as a deployer.
- **If EU use ever happens:** [A]
  - The Assistant is not high-risk (not an Annex III employment system, because it takes no recruitment, task-allocation or monitoring decisions).
  - Article 50(1) disclosure would apply.
  - Art 50(2) marking would apply to generated text unless an exemption covers it.
- **Recommendation:** say in-product that answers are AI-generated (live mode) or retrieved (practice mode). This meets the spirit of Art 50(1) at no cost. [A]

### Gaps
- The text of Articles 2, 50 and 113 could not be checked on eur-lex.
- The final adopted omnibus text and its Official Journal reference were not confirmed.

## 5. UK government AI regulation position in 2026; CMA/consumer law on misleading AI claims (brief)

### Takeaway
There is still no UK AI Act. Regulation is principles-based (the five white-paper principles, applied by existing regulators), plus the ICO's statutory AI code duty. Taventra's customers are businesses, so consumer law under the DMCC Act mainly governs Taventra's own marketing and any consumer-facing use. The general duty not to make misleading claims about AI capability still applies through the CMA and ASA, and through B2B marketing rules.

### Cited findings
- No standalone AI bill has been introduced. The King's Speech of 13/05/2026 reportedly had no AI bill. Regulation runs through existing regulators applying the five cross-sector principles from the March 2023 white paper. [S] — [Bratby Law](https://bratby.law/uk-ai-regulation-what-the-law-says/); [Scaffold Digital](https://www.scaffold.digital/news/uk-ai-regulation-in-2026-whats-in-force-whats-coming-and-what-your-business-should-do); [Grecta](https://grecta.com/uk-ai-regulation-and-safety-bill/)
- The Joint Committee on Human Rights recommended a risk-based AI bill on 14/09/2026. This is a recommendation, not law. [S] — [Scaffold Digital](https://www.scaffold.digital/news/uk-ai-regulation-in-2026-whats-in-force-whats-coming-and-what-your-business-should-do)
- The CMA published "Complying with consumer law when using AI agents" on 09/03/2026. It says consumer law and the DMCC Act's direct enforcement apply to AI conduct as to human conduct. Fines can reach 10% of global turnover. [S] — [GOV.UK guidance (search result)](https://www.gov.uk/government/publications/complying-with-consumer-law-when-using-ai-agents/complying-with-consumer-law-when-using-ai-agents); [TLT](https://tlt.com/insights-and-events/insight/agentic-ai-cma-publishes-guidance-on-consumer-law-and-dmcca-risks)
- The CMA's 2026–27 enforcement priorities include giving objectively false information. No AI-washing enforcement case was found. [S] — [CMA blog, 17/04/2026](https://competitionandmarkets.blog.gov.uk/2026/04/17/direct-consumer-enforcement-one-year-on/)

### Inferences
- **Marketing claims to avoid:** [A]
  - "Guarantees compliance".
  - "Never wrong".
  - "Certifies allergen safety".
  - "AI-powered" while only practice or retrieval mode is live.

  These track the project's own rules. B2B claims are also covered by the Business Protection from Misleading Marketing Regulations 2008 and the CAP Code.
- **Accurate labels.** Describe practice mode accurately, for example "built-in answers from your own records; no external AI model is used". [A]

### Gaps
- The GOV.UK CMA guidance was not opened directly.
- The Regulating for Growth Bill and its sandbox powers were not checked.

## 6. Food safety and allergens: FSA guidance and human responsibility

### Takeaway
No FSA guidance specifically about AI tools for allergen information was found. FSA best-practice guidance puts the responsibility on the food business: accurate, up-to-date written allergen information, named people responsible for updates, records of recipes and suppliers, and trained staff. That supports the design rule that the Assistant must never approve or certify allergen information, and that a human remains responsible.

### Cited findings
- The FSA's best-practice guidance for non-prepacked food (March 2025) says written allergen information should always be available, alongside a conversation between staff and customers. It recommends keeping ingredient, recipe and supplier records so allergen information stays accurate. [S] — [Allergy UK](https://www.allergyuk.org/news/17778/); [The Caterer](https://www.thecaterer.com/news/allergen-guidance-strengthened-by-food-standards-agency); [New Food Magazine](https://www.newfoodmagazine.com/news/249059/food-standards-agency-unveils-new-allergen-communication-expectations-for-uk-food-businesses/)
- The FSA allergen checklist asks for clear procedures and dedicated people to update written allergen information when recipes or ingredients change, plus annual allergen training. [S] — [FSA allergen checklist](https://www.food.gov.uk/business-guidance/allergen-checklist-for-food-businesses)
- The best-practice guidance is not itself a legal requirement. Allergen law is enforced by Trading Standards or Environmental Health. The guidance covers England, Wales and Northern Ireland, not Scotland. [S] — [Food Alert](https://www.foodalert.com/new-fsa-guidance-on-allergen-management-for-non-prepacked-food/)
- No FSA statement on AI or automated tools for allergen information was found. [S] — search above

### Inferences
- **Notice wording on allergens.** The AI notice should state: [A]
  - The Assistant can repeat or summarise allergen records that people have approved, and shows the source and approval status.
  - It does not create, change or approve allergen information.
  - Answers about allergens must be checked against the approved allergen record, and with the kitchen, before telling a customer.
  - The business remains legally responsible.
- **Live-mode allergen questions.** Answer only from approved allergen records, with citations. Refuse to infer allergen content from free text such as recipe notes. Show a fixed warning. [A]
- **Scotland.** The project has done a separate Food Standards Scotland review (task G6). Cross-reference it for Scottish customers. [A]

### Gaps
- food.gov.uk pages were not opened directly.
- Whether the FSA has said anything on AI since 2025 is unknown.

## 7. What comparable SaaS publish (page names and typical commitments)

### Takeaway
The vendors' own pages could not be reached (notion.com and slack.com were blocked), so only secondary summaries are available. Typical public commitments are: no training on customer data by default, contractual bans on LLM sub-processors training on data, short or zero retention by LLM providers, admin controls to turn AI off, and a separate AI security or privacy page. Atlassian reportedly moved to training on customer data by default from 17/08/2026, with an admin opt-out. That is a counter-example worth noting, not copying.

### Cited findings
- **Notion:** [S] — [Notion Security & Trust](https://trust.notion.com/notion-security-trust); [TrainingOptOut](https://trainingoptout.com/opt-out/notion/); [GreenlitBooks](https://greenlitbooks.com/field-notes/is-notion-ai-agents-safe)
  - It does not train on customer data by default, and AI sub-processors are contractually barred from training.
  - Enterprise workspaces get zero data retention at LLM providers. Other plans get 30 days or less.
  - An optional "Share data to improve Notion AI" setting exists.
  - Claude-based agents are reportedly outside its ZDR promise.
- **Slack:** it will not use customer data to train generative AI models unless the customer gives affirmative opt-in consent. Its page "Privacy principles: search, learning and artificial intelligence" sits at slack.com/trust (not fetched). [S] — [Jazz Security summary](https://jazz.security/dlp-explained/dlp-basics/how-to-control-ai-features-in-saas-apps/)
- **Atlassian:** reportedly announced in April 2026 that from 17/08/2026 it would use Jira, Confluence and JSM data to train AI by default. Org admins can opt out under admin.atlassian.com, then Security, then Data contribution. [S] — [CI blog](https://ci.computer/blog/jira-ai-training-confidential-data-opt-out); [Breeze](https://www.breeze.pm/articles/turn-off-ai-project-tools)
- **Deputy and Planday:** no AI feature pages were found in this session. [gap]

### Inferences
- **Recommended page name:** "AI Assistant notice" (or "How the Assistant uses your data"), linked from the Assistant panel, the privacy notice and the sub-processor list. [A]
- **Commitments Taventra can truthfully make now:** [A]
  - Practice mode sends no data outside Taventra Hub.
  - No model training on customer data.
  - Off by default, with the switch for managers only.
  - A monthly spend limit.
  - Sources are always shown.
  - No decisions about people.
  - No allergen approval.
  - Prompts and answers are logged in the business's own workspace (state the retention period).
- **Commitments that need Anthropic contract steps first:** "zero retention at our AI provider" needs ZDR to be obtained, and any UK or EU residency claim is not currently possible. [A]

### Gaps
- None of the vendor pages could be read first-hand.
- Deputy and Planday AI pages were not found.
- Every claim in this section must be re-verified on the vendor's own site before it is cited publicly.

---

### Suggested AI Assistant notice: content checklist (synthesis, [A] unless tagged)
1. **What it is.** It answers questions about your business's own SOPs, checklists and records, and drafts text, with sources shown. Label the current mode in the interface: "Practice mode: built-in answers; no external AI model" or "Live AI: answers generated by an AI model". This is consistent with the Anthropic Usage Policy disclosure [V] and Art 50(1) in spirit.
2. **Limits.** Answers can be incomplete or wrong. Check the linked source before acting. Commercial Terms D.3 requires this flow-down [V].
3. **What it never does.** It never makes decisions about people (hiring, rotas, pay, performance, discipline): Arts 22A–22D [V] and Usage Policy employment high-risk [V]. It never creates or approves allergen information. It never guarantees food safety or legal compliance.
4. **Who controls it.** Off by default. Only managers with the right permission can switch on live AI, per business, with a monthly spend limit.
5. **Data flow in live mode.**
   - What is sent: the question, relevant SOP text and record summaries, possibly including staff names.
   - What is never sent: HR & Pay data, and secrets.
   - Provider: Anthropic as sub-processor [V], with processing in the US [V] or global routing [V].
   - Transfer mechanism: UK Addendum [V].
   - Not used to train models [V].
   - Provider retention: none by default for non-Covered Models, ZDR if obtained, flagged content up to 2 years [V].
   - Taventra's own log retention period.
6. **Roles and rights.** The business is the controller, Taventra the processor. Staff can exercise their rights through their employer. Link to the privacy notice and DPIA summary.
7. **Acceptable use.** No unlawful, harmful or high-risk uses. Mirror the Anthropic Usage Policy [V].
8. **Change log and date.** A "last updated DD/MM/YYYY" line, and a commitment to notify businesses before changing provider.
