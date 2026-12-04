# Email provider options (Phase 6): not yet verified

_Researched 04/12/2026 at the owner's request ("Research free providers first"). Nothing has been signed up for or paid._

**Status: unverified.** This session's network blocked the providers' own websites, so the research used web search results only. No fact here is [V]:
- **[S-off]** means a search-result extract from the provider's official page (URL given). It still needs reading in full.
- **[S]** means a third-party source.
- **[A]** means an assumption.

Before any of this goes into COMPLIANCE_CHECKLIST.md or BUDGET.md, the owner or a session with access must read the official pages and upgrade the facts to [V].

## Needs

- Supabase Auth emails (confirm sign-up, invitation, password reset) through custom SMTP.
- App emails: escalation alerts and digests.
- Pilot volume under about 3,000 emails a month and about 100 a day.
- The product is commercial, so a free plan is only usable if its terms allow business use.

## Comparison

| Provider | Free plan | Commercial use on free plan | Cheapest paid | SMTP / API | EU/UK data, DPA | Needs our own domain |
|---|---|---|---|---|---|---|
| Brevo | Permanent; 300 emails a day; free-plan emails carry "Sent with Brevo" [S-off] | Terms (01/10/2025): use "for the sole purpose of your professional activity" [S-off] | Starter from about US$9/month, 5,000 emails [S-off] | Both [S-off] | Stored in the EU (France, Germany, Belgium); DPA in the terms [S-off]; UK transfer wording not confirmed | Yes in practice [S-off] |
| Resend | Permanent; 3,000 a month, 100 a day [S-off] | Terms silent | Not confirmed | Both [S-off] | DPA with EU SCCs and UK Addendum [S-off]; **stored data in the US**; EU sending region on paid plans only [S-off] | Yes: without one it only sends to your own address [S-off] |
| Scaleway TEM (France) | Pay as you go: 300 a month included, then €0.25 per 1,000 [S-off] | Terms not read | About €0.68/month at 3,000 emails [A] | Both [S-off] | Paris region only; DPA for all customers [S-off] | Probably [A] |
| Mailgun | 100 a day, 1 domain; without a card only 5 authorised recipients [S-off]; one review calls it a 30-day trial [S] | Terms not read | US$15/month, 10,000 emails [S-off] | Both [A] | EU region (Germany); Art. 28 DPA [S-off] | Yes [S-off] |
| MailerSend | 500 a month, 100 a day, branding [S-off]; one source says the free plan ended [S] | Terms not read | US$7/month, 5,000 [S-off] | Both [S-off] | DPA in terms [S-off]; hosting location unclear [S] | Probably [A] |
| Postmark | 100 a month [S-off] | Terms not read | US$15/month, 10,000 [S] | Both [A] | DPA with SCCs [S-off] | Probably [A] |
| Amazon SES | Free tier closed to new customers from 21/07/2026 [S] | — | About US$0.10–0.16 per 1,000 [S] | Both; London endpoint [S-off] | London region available; DPA not checked | Sandbox limits until production access [S-off] |
| SendGrid | No free plan; 60-day trial [S-off] | — | US$19.95/month [S-off] | Both [S-off] | EU residency only on Pro [S-off] | Probably [A] |

**Key URLs** (to re-read and verify):
- brevo.com/legal/termsofuse
- brevo.com/pricing
- help.brevo.com/hc/en-us/articles/208580669 (branding)
- help.brevo.com/hc/en-us/articles/360001005510 (hosting)
- resend.com/legal/dpa
- resend.com/security/gdpr
- resend.com/docs/knowledge-base/403-error-resend-dev-domain
- scaleway.com/en/docs/transactional-email/reference-content/tem-capabilities-and-limits
- mailgun.com/pricing
- mailgun.com/regions
- postmarkapp.com/pricing
- aws.amazon.com/ses/pricing
- support.sendgrid.com/hc/en-us/articles/35270136965403

## Provisional recommendation

**Brevo free plan.** It is:
- free and permanent;
- 300 emails a day;
- SMTP for Supabase Auth plus an API for alerts and digests;
- stored in the EU, with a DPA in its terms;
- the only provider whose terms positively expect business use.

Caveats:
- Possible "Sent with Brevo" branding; it is not confirmed whether this applies to SMTP or transactional email.
- It needs a verified domain.
- 300 a day may be tight for daily digests to every user.

**Fallback:** Scaleway TEM (EU-only, about €1/month; needs a card on file and a BUDGET.md entry).

## Owner decisions needed

1. **Domain.** Every realistic option needs our own verified domain, which is paid spend (BUDGET.md).
2. **Branding.** Is "Sent with Brevo" acceptable on pilot emails?
3. **Data location.** EU-only, or is US storage under SCCs, the UK Addendum and the UK Extension to the Data Privacy Framework acceptable (Resend)?
4. **Payment card.** Is a card on file acceptable even if spend is about £0–£1 a month (Scaleway, Mailgun)?
5. **Verification.** Allow the provider websites in the session's network settings, or check the key pages by hand, so the facts can be marked [V].

Until these are settled, Phase 6 sends alerts in the app and by phone push only.
