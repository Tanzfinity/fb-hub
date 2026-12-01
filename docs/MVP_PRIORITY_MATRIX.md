# MVP Priority Matrix

_Last updated: 01/12/2026_

Scoring 1–5. **Value** = customer pain × frequency of use. **Diff** = differentiation (1 = table stakes, 5 = rare). **Effort** = build effort (5 = hardest). **Risk** = legal/technical risk. Priority = judgement, not a formula.

| Capability | Value | Diff | Effort | Risk | Classification | Decision |
|---|---|---|---|---|---|---|
| Core: auth, orgs, locations, roles, permissions, RLS | 5 | 1 | 3 | 4 | Foundation | **MVP – Phase 1** |
| Entitlements & module catalogue | 4 | 2 | 2 | 2 | Foundation | **MVP – Phase 1/2** |
| Business-type onboarding & templates | 4 | 2 | 3 | 1 | Standard | **MVP – Phase 2** |
| Checklists (opening/closing, recurring, evidence) | 5 | 1 | 3 | 2 | Table stakes | **MVP – Phase 3** |
| Tasks (one-off, recurring, assignment, escalation) | 4 | 1 | 3 | 1 | Table stakes | **MVP – Phase 3** |
| SOP library with versioning, approval, acknowledgement | 4 | 4 | 3 | 2 | Differentiating (loop) | **MVP – Phase 3** |
| Shift handovers (structured, convertible to tasks) | 4 | 4 | 2 | 1 | Differentiating [A] | **MVP – recommend Phase 3** |
| Temperature records + corrective actions | 5 | 1 | 2 | 3 | Table stakes | **MVP – recommend Phase 3** (as checklist item type) |
| Manager Action Centre (lite) | 5 | 3 | 2 | 1 | Partially differentiating | **MVP – Phase 3 lite**, full Phase 6 |
| Staff profiles & assignments | 4 | 1 | 2 | 3 (personal data) | Standard | **MVP – Phase 4** (basic profiles in Phase 1) |
| Training Academy (courses, quizzes, certificates) | 4 | 2 | 4 | 2 | Standard | **Phase 4** |
| SOP-linked training assignment | 4 | 4 | 2 | 1 | Differentiating | **Phase 4** |
| Skills & competency matrix | 3 | 2 | 3 | 1 | Standard | **Phase 4** |
| Food safety incidents, cleaning schedules | 4 | 1 | 2 | 3 | Table stakes | **Phase 5** |
| Allergen database & recipe change control | 5 | 4 | 4 | 5 | Differentiating, high liability | **Phase 5** (legal wording review first) |
| Offline completion (checklists, temps) | 4 | 2 | 4 | 3 | Standard, quality edge | **Phase 3 design, Phase 5 hardened** |
| Notifications (in-app; email) | 4 | 1 | 2 | 1 | Standard | In-app Phase 3; email Phase 6 (needs SMTP) |
| Reporting & analytics | 3 | 1 | 3 | 1 | Standard | **Phase 6** |
| Menu & product knowledge | 3 | 2 | 2 | 2 | Standard | Phase 5 (shares allergen/recipe model) |
| Equipment & maintenance | 3 | 1 | 2 | 1 | Standard | Phase 7 (fault reports via handover earlier) |
| Audits & inspections | 3 | 1 | 3 | 1 | Standard | Phase 7 (reuses checklist engine) |
| Stock & inventory | 3 | 1 | 4 | 2 | Crowded | Phase 7 |
| Events & banqueting | 2 (hotel: 4) | 2 | 3 | 1 | Niche | Phase 7 |
| Multilingual content | 3 | 2 | 3 | 2 | Standard-ish | Architecture Phase 1; content later |
| Stripe billing | — | — | 3 | 3 | Commercial | Prepared only; activation requires approval |

## Recommended first pilot scope ("MVP 1")

Core Platform + Onboarding + **Daily Operations** (checklists incl. temperature items, tasks) + **SOP Library** (versioning, approval, acknowledgement) + **Shift Handovers** + **Action Centre lite** + basic staff profiles.

Rationale: this delivers daily-use value (checklists/temps), the core differentiating loop (SOP change → acknowledgement → proof), and the manager's daily reason to log in (Action Centre), while deferring the highest-liability area (allergens) until the foundation and audit trail are proven.

This **adjusts the specified roadmap** by pulling temperature records and handovers into Phase 3. It is a recommendation for approval, not a decision taken.
