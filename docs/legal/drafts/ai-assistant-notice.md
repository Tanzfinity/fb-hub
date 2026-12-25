> **Pilot version 1.0** · Last updated 25/12/2026

# The Taventra Hub Assistant: how it works and how it uses data

This notice is for everyone who uses the Assistant in Taventra Hub, and for the businesses that decide how it is set up. It explains in plain English what the Assistant does, what it does not do, and what happens to your data.

## In short

- **Today the Assistant runs in practice mode. Nothing you ask is sent outside Taventra Hub, and no AI model is used.**
- The Assistant only uses information you are already allowed to see in Taventra Hub, and it shows you where its answer came from.
- It **never makes decisions about people**, and it **never approves or confirms allergen information**.
- Answers can be wrong or incomplete. **Always check the source before you act.**
- Live AI answers would only be switched on if your business chooses them, and only after we have given notice.

## What the Assistant does

The Assistant has two parts:

- **Ask the Assistant**, for staff: answers questions such as "How do we close down the fryer?" from your business's own **published** procedures (SOPs).
- **Manager Assistant**, for managers: helps you see what needs doing today, using your Action Centre alerts, your tasks, upcoming events, stock levels and shift numbers. It can suggest follow-up tasks.

Every answer shows its **sources**: the procedures or records it used, so you can open and check them.

## What the Assistant does not do

- **It does not make decisions about people.** It does not hire, schedule, pay, rate, discipline or dismiss anyone, and it does not rank or score staff. Managers stay responsible for every decision about their team.
- **It does not change your records.** At most, if a manager has allowed it, it creates a follow-up task for the person who asked. It never changes any other record.
- **It never approves allergen information** and never says whether a dish or food is safe or suitable for someone with an allergy or intolerance. Questions like that get a fixed reply: check the approved allergen information and ask the chef or a manager. These questions are never passed to an AI model.
- **It does not make your business compliant or your food safe.** Taventra Hub supports record-keeping; the business remains responsible for food safety, allergen information and the law.
- **It does not see HR & Pay data.** Pay rates, National Insurance numbers, dates of birth and other HR & Pay details are never used by the Assistant.
- **It does not see more than you can.** It searches and reads only what your own permissions in Taventra Hub let you open.

## Practice mode (how it works today)

In practice mode, answers are built inside Taventra Hub from your own records, using search and fixed templates. **No AI model is used, and no question or record is sent to any company outside Taventra Hub and its hosting providers** (listed on our [sub-processors page](/legal/sub-processors)).

## If your business switches on live AI answers

We do not offer live AI answers yet. If we do, this is how it would work.

**Who decides.** Your business decides. Only a person with permission to manage the Assistant (by default, owners and administrators) can switch live answers on or off, and they can set a monthly limit on use. We will give every business at least 30 days' notice, and add the AI provider to our [sub-processors page](/legal/sub-processors), before live answers are available. Live answers are labelled in the Assistant as AI-generated, so you always know which kind of answer you are reading.

**What is sent to the AI provider.** Only what is needed to answer the question:

- the question (up to 500 characters);
- for staff questions: the text of the published procedures that match the question;
- for Manager Assistant questions: a short summary of what that manager can already see, such as the titles and details of today's alerts and tasks, upcoming events with guest numbers, stock levels and the number of shifts. Record titles may include the names of staff.

**What is never sent:** HR & Pay data, passwords or security keys, and questions about whether food is safe for someone with an allergy.

**The provider.** Anthropic Ireland, Limited (Dublin, Ireland), with processing and storage by its affiliate Anthropic, PBC in **the United States**. Anthropic offers no option to keep this processing in the UK or EU. The transfer is protected by the UK Addendum to the EU standard contractual clauses in Anthropic's data processing terms. Anthropic acts as our sub-processor and may use the data only to provide the service to us.

**No training.** Anthropic's commercial terms say it may not train its AI models on our customers' content. We do not use your content to train AI models either.

**How long it is kept.**

- **At Anthropic:** Anthropic says it deletes questions and answers within **30 days**. If content is flagged for possible misuse under its usage policy, Anthropic may keep it for **up to 2 years**. It may keep data for longer where the law requires.
- **In Taventra Hub:** questions are kept for **90 days** and then deleted automatically, whichever mode is used. Answers are not stored. You can see your own questions; people who manage the Assistant can see all of your business's questions, so that they can check how it is used.

## Please keep sensitive information out

Do not type HR, pay, health, disciplinary or other sensitive personal information into the Assistant, about yourself or anyone else. That includes guests' allergies or medical conditions. The Assistant does not need it to work. In live mode, anything you type in a question is sent to the AI provider.

## Answers can be wrong

Practice-mode answers depend on your records being complete and up to date. AI-generated answers can sound confident and still be wrong, out of date, or miss something important. **Do not rely on any factual statement in an answer without checking it against the source record or with a manager.** This matters most for food safety, allergens, health and safety, and anything to do with staff.

If an answer looks wrong, tell your manager.

## How to switch it off

- **Live AI answers:** a person who manages the Assistant can switch back to practice mode at any time in **Assistant → Settings**. No further data is sent to the AI provider from that moment.
- **The whole Assistant:** an owner or administrator can switch the Assistant module off in **Settings → Modules**. Its history is then hidden, though not deleted.
- **You personally:** you do not have to use the Assistant. Everything it does can also be done in the rest of Taventra Hub.

## Who is responsible for your data

Your **employer** (the business that uses Taventra Hub) is the **controller** of the data in its workspace, including your questions. It decides whether to use the Assistant and how. **Taventra Hub** ("Taventra") is its **processor**: we run the service on its instructions, under a data processing agreement. Your employer's staff privacy notice explains its lawful basis and your rights.

You have rights over your personal data, including the right to see it, to have it corrected, and in some cases to object or have it deleted. Please ask your employer first. We will help them respond.

## Questions and complaints

1. **Ask your employer** (your manager or the person who looks after data protection). They must provide a way to complain about how your data is used, acknowledge your complaint within 30 days, and tell you the outcome.
2. **Contact us** by email at {{EMAIL}}, or by post at Taventra Hub, Inglewood, Llanwddyn, SY10 0LX, United Kingdom. If your question is about your employer's use of the Assistant, we will pass it to them promptly and help them deal with it.
3. **Complain to the regulator.** You can complain to the Information Commission (ICO): [ico.org.uk/make-a-complaint](https://ico.org.uk/make-a-complaint/), or ICO, 4th Floor, No.3 Circle Square, 5 Hawkshaw Street, Manchester M1 7BL.

## Changes to this notice

We will update this notice if the Assistant changes, and give businesses notice before any change in how data is sent outside Taventra Hub. The date at the top shows when it last changed.

---

## Drafting notes (remove before publishing)

### Sources

- **Product facts** [V, repository and project records]:
  - Practice mode is the default and only working mode: no key and no account (SECURITY.md §1aa; COMPLIANCE_CHECKLIST 12.2; `src/modules/assistant/live.ts` "NOT IN USE YET").
  - Allergy-safety questions are stopped before any search or AI call (COMPLIANCE_CHECKLIST 12.1, `isAllergenSafetyQuestion`).
  - Reads run as the signed-in person under RLS, with no HR & Pay data (12.3).
  - Questions are kept 90 days and answers are not stored (12.4; migration `20261204222023_p8a_assistant.sql`).
  - Automation level: suggest, draft or routine; the Copilot at most creates tasks for the asker (12.5).
  - The `assistant.manage` permission chooses the mode and sets the monthly limit; by default it goes to roles holding `modules.manage` (migration).
  - Questions are capped at 500 characters (SECURITY.md §1aa).
  - The data sent to the model is as built: SOP text up to 6,000 characters per SOP; Copilot records JSON of up to 20,000 characters covering attention items, the asker's tasks, events (title, start, guest numbers, status), stock and shift counts (`live.ts`, `records.ts`).
  - Prompts forbid allergen-safety and compliance claims (`live.ts`).
- **Anthropic** [V]:
  - The contracting entity for UK customers is Anthropic Ireland, Limited, with Irish law and Dublin arbitration: [Commercial Terms](https://www.anthropic.com/legal/commercial-terms).
  - "Anthropic may not train models on Customer Content from Services": same, s.B.
  - Customers must tell their users "that factual assertions in Outputs should not be relied upon" without checking (s.D.3). That flow-down is the "Answers can be wrong" section.
  - Anthropic is the processor; SCCs plus UK Addendum B.1.0; breach notice within 48 hours; deletion 30 days after termination; 15 days to object to its sub-processors: [DPA](https://www.anthropic.com/legal/data-processing-addendum).
  - Retention of 30 days, flagged content up to 2 years and classification scores up to 7 years: [privacy centre](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data). The platform docs say content is "not retained by default" except for Covered Models: [API and data retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention). The notice uses the conservative 30 days.
  - Inference geography is "global" or "us"; workspace storage is "us" only: [Data residency](https://platform.claude.com/docs/en/manage-claude/data-residency).
  - The Usage Policy (effective 12/11/2026) requires AI disclosure, and treats employment uses ("pay or shift changes, … performance evaluation or discipline") as high risk: [Usage Policy](https://www.anthropic.com/legal/aup) [V, earlier notes].
- **No solely automated significant decisions:** UK GDPR Articles 22A–22D (DUAA 2025 s.80), in force 05/02/2026: [V] [legislation.gov.uk s.80](https://www.legislation.gov.uk/ukpga/2025/18/section/80). The conclusion that the Assistant is out of scope is [A] and depends on the guardrails staying in place.
- **ICO:** in "the vast majority of cases" AI use triggers a DPIA, and a decision not to do one must be documented: [V] [ICO AI guidance, accountability](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/artificial-intelligence/guidance-on-ai-and-data-protection/what-are-the-accountability-and-governance-implications-of-ai/). Privacy information must be given before data is used in an AI system: [V] [ICO AI transparency](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/artificial-intelligence/guidance-on-ai-and-data-protection/how-do-we-ensure-transparency-in-ai/).
- **Complaints:** s.164A DPA 2018 (acknowledge within 30 days); processors should pass complaints on: [V] [s.164A](https://www.legislation.gov.uk/ukpga/2018/12/section/164A); [V] [ICO complaints guidance](https://ico.org.uk/for-organisations/how-to-deal-with-data-protection-complaints/how-do-we-prepare-to-handle-data-protection-complaints/). The ICO's Manchester head office address (moved 28/09/2026): [V] [ICO address change](https://ico.org.uk/about-the-ico/media-centre/news-and-blogs/2026/10/ico-head-office-address-change/). The "make a complaint" URL was **not opened** in research, so check it.
- **EU AI Act:** very likely out of scope for UK-only use; the AI disclosure label follows Article 50(1) in spirit [A/S] (ai_assistant_legal.md §4).

### Open points and owner actions before live AI is switched on

1. **Owner approvals** (LAUNCH_REMINDERS §2): approve an AI budget and record it in BUDGET.md; open an Anthropic API account with a spend limit; accept the Commercial Terms and DPA; add `ANTHROPIC_API_KEY` in Vercel (server only); re-check the models and their prices.
2. **Give [30] days' notice** to all businesses and add Anthropic to the active sub-processor list **before** the switch is offered (DPA clauses 6.3 and 6.7).
3. **DPIA:** record one, or document why one is not needed, before live mode. Cover the new sub-processor, the US transfer, staff names in record titles, the risk of inaccurate answers, retention on both sides, and the manager switch with its limit. Prepare DPIA material that customers can use.
4. **`inference_geo`:** `live.ts` does not set it, so the default is "global". Set it to "us" (about 1.1 times the price) so that "[THE UNITED STATES]" is accurate, or change the wording to "the United States and other countries where Anthropic operates".
5. **Retention conflict at Anthropic:** ask Anthropic which statement is binding, or keep "within 30 days". Do not use Covered Models (Fable or Mythos), the Batch API or the Files API without updating this notice. Consider asking for zero data retention, and only claim it if it is granted.
6. **Retrieve Anthropic's sub-processor list** (trust.anthropic.com, not reachable in research) and record its date. Check its certifications.
7. **Transfer chain:** the UK-to-Ireland leg relies on UK adequacy regulations for the EEA [A, not re-verified]; the onward leg to the US relies on SCCs plus the UK Addendum. Anthropic is not on the DPF list according to a third-party check [S] ([sonomos.ai](https://sonomos.ai/blog/anthropic-openai-google-dpf-sccs-2026/)). The solicitor should confirm how to describe this.
8. **Product items the notice assumes:**
   - an in-app label distinguishing practice answers from AI-generated ones (confirm the exact UI text);
   - "Assistant → Settings" and "Settings → Modules" paths (confirm the labels);
   - an optional "report this answer" control (not built; remove the bracket if not added);
   - minimising staff names in Copilot record summaries before live mode (ai_assistant_legal.md §1 recommends pseudonymising where names are not needed).
9. **Acceptable use:** the Terms need a clause mirroring Anthropic's Usage Policy, including no high-risk employment uses, because Taventra is responsible for its users' compliance.
10. **Questions log visibility:** assistant managers can read everyone's questions. Customers should mention this in their staff privacy notice. Consider whether 90 days is the right default.
11. **Marketing:** do not describe the product as "AI-powered" while only practice mode is live (ai_assistant_legal.md §5).

**Decisions applied 05/12/2026 (owner)**

- 05/12/2026: Taventra's legal entity named as Tanzfinity LTD; postal address Inglewood, Llanwddyn, SY10 0LX, United Kingdom; privacy email replaced with {{EMAIL}}.
- 05/12/2026: "[THE UNITED STATES]" kept as "the United States": the owner has decided the app will pin live AI processing to the US (open point 4: `inference_geo: "us"` must be set in `live.ts` before live mode is switched on, or this wording changes).
- 05/12/2026: The "Report this answer" option was removed: `src/modules/assistant` has no such control (checked 05/12/2026). Re-add the sentence if one is built (open point 8).
- 05/12/2026: Notice before live answers set at 30 days, matching the sub-processor change notice.
- 05/12/2026: Header changed to the website version line; links updated to the final site paths (/legal/sub-processors).
- 25/12/2026: The owner confirmed that Tanzfinity LTD is **not registered yet**, so the page names only Taventra Hub: no company name, number, "registered in England and Wales" or registered office. The address stays as a postal address. When the company is incorporated, put its details back (`docs/LAUNCH_REMINDERS.md` §1a; earlier wording in git before this date).
