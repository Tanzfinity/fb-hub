# Email provider options (Phase 6): second-pass research, not yet verified

_This replaces the first pass of 04/12/2026 (owner: "Research free providers first", then "do a deeper research for an email provider"). Still research only._

_Researched 04/12/2026 (all "accessed" dates below are 04/12/2026). Research only: nothing was signed up for, no account was created, no form was submitted and nothing was paid._

## Update 31/12/2026: Resend looked at again (owner's question)

Resend's site could not be opened from this session; these are search extracts of its own pages [S-off].

| | Resend | Scaleway |
|---|---|---|
| Free | 3,000 a month, at most 100 a day, 3 domains | 300 a month |
| Next step | US$20 a month: 50,000, no daily limit, 10 domains | €0.40 for each further 1,000 from 01/01/2027, no monthly fee |
| Where addresses and email logs are kept | United States, whatever sending region is chosen; no setting changes it. Kept 30 days | Paris only |
| UK transfer | UK Addendum, and the UK Extension to the EU-US Data Privacy Framework | UK to France is covered by the UK's adequacy rules |
| Supabase sign-in emails | Own guide | Standard SMTP |

- About 5,000 emails in a month: US$20 with Resend, about €1.90 with Scaleway [A, our sum].
- Not found: whether Resend's free plan may be used commercially. Two of its pages disagree on the price of 100,000 emails (US$35 and US$90).
- **Recommendation unchanged: Scaleway**, because staff and guest addresses stay in Europe and there is no 100-a-day limit. Resend is a sound second choice, easier to set up. App email goes through one small part of the code, so changing provider later is a small job.
- Either needs a domain of our own. Nothing has been opened or bought.
- **Owner's decision, 31/12/2026: Scaleway.** The domain and the account still need a yes when they are bought.

**Many businesses on one Scaleway account** (search extracts of Scaleway's pages, 31/12/2026 [S-off]):

| Way | Sender a guest sees | Needs |
|---|---|---|
| 1. One Taventra domain for all (starts here) | "Oakmere House", from an address on our domain; Reply goes to the business's own address | One domain; no limit on how many businesses use it [A] |
| 2. The business's own domain (later, for those that want it) | The business's own address | Records added to its domain; more than 5 domains needs the Scale plan, €80 a month with 100,000 emails |

- The account starts at 10,000 emails a month and is raised on request. Scaleway only sends: replies go to each business's own mailbox.
- A domain whose reputation score falls below 50 is locked, which would stop every business that shares it. So: staff and guest emails on separate sub-domains, a daily cap per business, dead addresses never tried again, no marketing.
- Not found: Scaleway's rule for software companies that send for their customers. Ask Scaleway before the first real business. Its pages also disagree on the number of domains.
- Sources: https://resend.com/pricing, https://resend.com/docs/dashboard/domains/regions, https://resend.com/security/gdpr, https://resend.com/changelog/three-domains-on-the-free-tier, https://www.scaleway.com/en/transactional-email-tem/pricing-update-january-2027/

---

## 0. Read this first: verification status

**No fact in this report is [V].** This session's network blocked the providers' own websites again:
- fetching `www.brevo.com/pricing/` and `resend.com/pricing` both failed with a DNS error ("host is outside the session's allowed network domains");
- as instructed by the tool, no further provider sites were tried after two hosts failed the same way.

All findings therefore come from a web-search tool that returns extracts of pages. Tags used:
- **[S-off]**: a search-engine extract of the provider's **own** official page (URL given). It is a third-party ([S]) channel, because the page was not read in full by me. It is stronger than an ordinary [S], but it must still be read in full before it is relied on.
- **[S]**: a third-party source (review site, directory, competitor, forum).
- **[A]**: my own assumption or inference.
- **[V]**: none. To upgrade facts to [V], the owner (or a session whose network allows these hosts) must open the URLs listed. The hosts needed are listed in section 7.

Prices change often; all figures are as indexed by the search tool and may already be out of date.

---

## 1. Summary and recommendation

### Key Supabase constraints (apply to every provider)
- Supabase Auth custom SMTP starts with a rate limit of **30 messages per hour**, adjustable on the Rate Limits page [S-off: supabase.com/docs/guides/auth/auth-smtp]. Without custom SMTP the built-in provider only sends to project team members, about 2 emails per hour [S-off: supabase.com/docs/guides/auth/rate-limits].
- Brevo's Supabase page says **Supabase Edge Functions cannot open outgoing connections on ports 25 or 587**, so app emails from Edge Functions should use an HTTP API [S-off: brevo.com/integrations/supabase]. Our app emails (alerts, digests) should therefore go through each provider's **HTTP API**, and only Supabase Auth uses SMTP [A].
- A known Supabase discussion reports password-recovery emails failing through Resend on port 465; trying 587/STARTTLS is suggested [S: github.com/orgs/supabase/discussions/41650].

### (a) Pilot now (< 3,000/month, ~100/day), ranked

1. **Brevo free plan.**
   - Why: permanent free plan, 300 emails/day, no card [S-off]. SMTP and HTTP API on the free plan [S-off]. Brevo has its own Supabase SMTP guide [S-off]. Data stored in the EU (France/Belgium/Germany; own servers, OVH and Google Cloud) [S-off]. DPA is Appendix 3 of the terms [S-off]. The terms expect professional use [S-off].
   - UK transfer: the EEA is covered by UK adequacy regulations, so UK→EU transfer needs no extra safeguard [S-off: ico.org.uk]. Whether Brevo's DPA also has UK Addendum wording was **not found**.
   - Caveats:
     - Branding: Brevo's help centre says free plans "always display" the Brevo logo in the footer. The extract is about campaigns. **Whether this applies to transactional/SMTP email is still unconfirmed** [S-off].
     - Third-party docs say Brevo activates SMTP/transactional accounts manually, typically 1–2 business days [S].
     - Brevo says it will not reactivate an account a second time after a transactional suspension [S, citing Brevo]. Trustpilot users report suspensions at sign-up without explanation [S].
2. **Scaleway Transactional Email (TEM)**, pay as you go.
   - Why: EU-only processing in Paris. Scaleway states no TEM data is replicated, cached or backed up outside the EU and no dedicated subprocessor handles email content [S-off]. Standard SMTP (587/465/2465) plus an API [S-off].
   - Cost: 300 emails/month free, then €0.25 per 1,000 [S-off]. That is about **€0.68/month at 3,000** [A: arithmetic, ex-VAT].
   - Caveats:
     - It is a cloud account, so a payment card and possibly identity validation are expected [A, plus S-off on identity validation for "several products"].
     - One Trustpilot report describes a new account being restricted within hours [S].
     - There is no Supabase-specific guide [S-off].
3. **Resend free plan.**
   - Why: 3,000/month and 100/day, which fits the pilot exactly [S-off]. No card needed [S-off: terms]. First-class Supabase SMTP docs [S-off].
   - Caveats:
     - **Customer data is stored in the US**, even with the Ireland sending region [S-off].
     - Transfers rely on the EU-US DPF plus UK Extension, and UK SCCs (EU SCCs plus the UK Addendum) in the DPA [S-off].
     - Only acceptable if the owner accepts US storage.

Close alternatives:
- **Mailjet free**: 6,000/month, 200/day, no card. EU storage on Google Cloud per Mailjet's own page [S-off]. Logo and commercial-use terms are unconfirmed.
- **SMTP2GO free**: 1,000/month, 200/day, does not expire. EU accounts are placed in Amsterdam [S-off].

### (b) Growth to ~20,000–50,000/month, ranked

1. **Scaleway TEM.**
   - About €12.40/month at 50,000 on pay as you go [A: (50,000 − 300) × €0.25/1,000, ex-VAT].
   - A "Scale" plan is €80/month for 100,000 [S-off].
   - EU-only data is the strongest compliance story.
   - Caveat: Scaleway is a general cloud provider with a smaller deliverability/support footprint than specialists. This is an [A], not sourced.
2. **Resend Pro**: US$20/month for 50,000, no daily limit [S, multiple; S-off blog extract]. Best developer experience, but US storage.
3. **Brevo paid.** The search found no price for 20k–50k transactional email. Starter is about US$9/month from 5,000 emails [S-off]. Must be checked.

Others for the growth stage:
- **Zoho ZeptoMail**: US$2.50 per 10,000 credits [S-off], so about US$12.50 for 50k [A]. Paid credits are valid for 6 months [S-off]. An EU data centre is available via zoho.eu sign-up [S-off].
- **Amazon SES London**: cheapest per email, but a sandbox, more operational work and no free tier for new customers.

### Overall
- Brevo for the pilot if branding on transactional email turns out to be absent or acceptable. Otherwise Scaleway from day one.
- Scaleway is also the natural growth path for EU-only data.
- Resend is the best technical fit, but only if US storage is acceptable.

---

## 2. Comparison table

All prices are ex-VAT unless stated. VAT treatment was not shown in any extract.

| # | Provider (HQ) | Free plan | Commercial use on free plan | Branding on free (transactional) | Cheapest paid | SMTP / API / Supabase doc | Data location; DPA; UK transfer | Own domain needed | New-account restrictions | Fit |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | **Brevo** (FR) | Permanent, 300/day, no card [S-off] | Terms: "for the sole purpose of your professional activity" [S-off] | Help centre: free plans always show logo (campaign context); transactional **unconfirmed** [S-off] | Starter ~US$9/mo, from 5,000/mo [S-off]; GBP not found | Both; official Supabase guide [S-off] | EU (FR/BE/DE) [S-off]; DPA = Terms App. 3 [S-off]; UK→EEA adequacy [S-off ICO]; UK Addendum not found | Verified sender required [S-off] | Manual SMTP activation 1–2 days [S]; suspension reports [S] | **Pilot #1** |
| 2 | **Scaleway TEM** (FR) | 300/month included, PAYG after [S-off] | Not read | None found [A: no evidence either way] | €0.25/1,000; Scale €80/mo for 100k [S-off] | Both; generic Supabase SMTP works [S-off]; no Supabase guide | Paris only; no TEM subprocessors [S-off]; DPA [S-off]; UK→EEA adequacy | Yes, SPF+DKIM [S-off] | Identity validation for some products [S-off]; lock-out anecdote [S] | **Pilot #2, Growth #1** |
| 3 | **Resend** (US) | 3,000/mo, 100/day, no card [S-off] | Terms extract silent [S-off] | None reported [A] | Pro US$20/mo, 50,000 [S] | Both; official Supabase guide (smtp.resend.com:465) [S-off] | **Stored in US**; EU sending region (Ireland) does not move account data [S-off]; DPA with UK SCCs and DPF UK Extension [S-off] | Yes [S-off, earlier pass] | — | **Pilot #3, Growth #2** if US storage accepted |
| 4 | **Mailjet** (FR, Sinch) | 6,000/mo, 200/day, no card [S-off] | Not found | Unclear; reviews say logo on free [S] | Not found | Both [S-off] | EU (Google Cloud) [S-off, older page]; Sinch DPA with SCCs [S-off] | Probably [A] | — | Strong alternative; verify logo |
| 5 | **SMTP2GO** (NZ) | 1,000/mo, 200/day, permanent [S-off] | Not found | Not found | ~US$10–15/mo [S, conflicting] | SMTP + API [A]; EU host mail-eu2.smtp2go.com [S-off] | EU accounts in Amsterdam [S-off]; DPA in dashboard [S-off] | Probably [A] | Support limited after 14 days on free [S-off] | Good fallback |
| 6 | **Lettermint** (NL) | 300/mo, no daily cap [S-off changelog] | Not found | Not found | From €10/mo (10,000 step) [S-off] | API; SMTP [S] | EU/EEA only, EU subprocessors (UpCloud, OVH) [S/S-off]; DPA covers SMTP [S-off] | Probably [A] | — | EU-native; free tier too small |
| 7 | **Mailgun** (US, Sinch) | 100/day; without card only authorised recipients (max 5) [S-off] | Not found | Not found | Basic US$15/mo, 10,000 [S-off] | Both [S-off] | US or EU region at self-serve sign-up [S-off]; one page lists EU only on paid plans [S-off, possibly outdated]; DPA with UK Addendum [S-off] | Yes [S-off] | Authorised recipients only without card [S-off] | Not cheapest |
| 8 | **MailerSend** (LT/US) | 500/mo, 100/day; **card required** [S-off] | Not found | **"Delivered with MailerSend" on all HTML, SMTP and templated emails** [S-off] | Hobby ~US$7/mo [S] | Both [S-off] | Location not found; DPA with UK Addendum, part of terms [S-off] | Probably [A] | Card required [S-off] | Drop (branding) |
| 9 | **Postmark** (US) | 100/mo, never expires [S-off] | Not found | None reported [A] | Basic US$15/mo, 10,000 [S-off] | Both [A] | **US only**, "no current plans" for EU servers [S-off]; DPA with SCCs [S-off]; UK Addendum not found | Probably [A] | — | Drop (US-only, cost) |
| 10 | **Amazon SES** (US; London region) | **No SES free tier for new customers from 21/07/2026**; general AWS credits instead [S-off] | n/a | None | Essentials ~US$0.16/1,000 default; à la carte US$0.10/1,000 [S-off/S] | Both; regional SMTP endpoint [A] | Region eu-west-2 London; AWS DPA + UK GDPR Addendum in Service Terms [S-off, historical page] | Yes | Sandbox: 200/day, verified recipients only, until production access [S-off] | Growth option only |
| 11 | **Zoho ZeptoMail** (IN) | **Trial only**: 1 credit (10,000 emails, 100/day), valid 1 month [S-off] | n/a | Not found | US$2.50 per 10,000 credits, valid 6 months [S-off] | Both [A] | EU DC via zeptomail.zoho.eu [S-off]; DPA not found | Yes [A] | Account review before purchase [S-off] | Growth option |
| 12 | **Mailtrap** (UA/US) | 4,000/mo, 150/day, 1 domain [S-off] | Not found | Not found | Not found | Both [S-off] | Global (US) or EU region chosen at sign-up [S-off DPA]; DPA public, though one extract ties it to custom tier [S-off conflict] | Yes [A] | — | Possible; verify |
| 13 | **Elastic Email** (CA) | 100/day, no expiry [S-off] | Not found | "Elastic Email branding" on free [S] | Email API US$19/mo, 50,000 [S-off] | Both [S] | US, Canada, EU DCs; per-account region unclear [S-off]; DPA page dated 2018 [S-off] | Yes [A] | New-account limits exist [S-off title only] | Drop (branding, unclear region) |
| 14 | **SendGrid** (US) | **None**; free plan retired from 27/05/2025; 60-day trial [S-off] | n/a | n/a | Essentials US$19.95/mo [S-off] | Both | EU data residency only on Pro/Premier [S] | Yes | — | Drop |
| 15 | Sweego (FR) | ~100/day [S, conflicting] | — | — | ~€10/mo [S] | Both [S] | France [S] | — | — | Not researched further |

---

## 3. Per-provider detail

### 3.1 Brevo (formerly Sendinblue; Paris, France)

**1. Free plan.**
- "Forever free plan with a sending limit of 300 emails per day" [S-off: https://www.brevo.com/free-smtp-server].
- The pricing page title reads "Free forever, no credit card needed" [S-off: https://www.brevo.com/pricing/].

**2. Commercial use.**
- Terms of Use, version 1 October 2025: users agree to use the Services "for the sole purpose of your professional activity, excluding any use as a non-professional or consumer" [S-off: https://www.brevo.com/legal/termsofuse/].
- This applies to all plans. No free-plan-specific restriction was found, but Appendix 7 (Anti-spam policy) was not read.

**3. Branding.**
- Help article "Will my contacts know that I'm using Brevo?": free plans always display the Brevo logo in the footer. Starter can buy removal. Standard and above do not show it "in campaigns" [S-off: https://help.brevo.com/hc/en-us/articles/209429285].
- Legacy plans article: the logo cannot be removed on the legacy Free plan [S-off: https://help.brevo.com/hc/en-us/articles/31123777422098].
- **Unresolved:** no source says explicitly whether SMTP/API transactional messages carry the footer. This needs a test send or a full read of the article.

**4. Cheapest paid.**
- Starter "starting at 5,000 emails per month", US$9/month or US$97/year in a USD variant of the page [S-off: https://www.brevo.com/pricing/?currency=USD].
- No GBP price and no VAT information found. No price found for 20k–50k transactional email.

**5. SMTP/API.**
- Host `smtp-relay.brevo.com`, ports 587 (STARTTLS) or 465 (SSL/TLS).
- Username is the Brevo login email. The password is an **SMTP key**, not an API key.
- The sender must be a verified Brevo sender.
- Source: [S-off: https://developers.brevo.com/docs/supabase-smtp-integration].
- Edge Functions cannot use ports 25/587, so use the HTTP API for app email [S-off: https://www.brevo.com/integrations/supabase/].

**6. Data location and DPA.**
- "The hosting servers on which Brevo processes and stores its databases are all located within the European Union, on our own servers, on Google Cloud" [S-off: https://help.brevo.com/hc/en-us/articles/360001005510].
- The infrastructure page names OVH (France, Germany) and Google Cloud (Belgium) [S-off: https://www.brevo.com/ai/own-infrastructure/].
- SMTP relays store no data [S-off].
- DPA is Appendix 3 of the Terms [S-off: termsofuse].
- UK: the EEA is covered by UK adequacy regulations [S-off: https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/international-transfers/adequacy-regulations/is-the-restricted-transfer-covered-by-adequacy-regulations]. Onward transfers by Brevo (e.g. the OpenAI-based chatbot named in the privacy policy) were not checked [S-off: https://www.brevo.com/legal/privacypolicy/].

**7. Domain.** A verified sender is required [S-off]. Domain authentication (SPF/DKIM/DMARC) is expected [A].

**8. Approval.**
- "If your account was suspended right after signup, it means our system detected an anomaly during the registration process" [S-off: https://help.brevo.com/hc/en-us/articles/360017299259].
- Manual activation of SMTP, typically 1–2 business days [S: https://wpmailsmtp.com/fr/docs/permission-denied-smtp-account-not-activated/].

**9. Risks.**
- No second reactivation after a transactional suspension [S: https://wpmailsmtp.com/docs/account-blocked-malicious-behavior/].
- User reports of suspension or validation refusal without reasons [S: https://trustpilot.com/review/brevo.com].
- Billing continues during a suspension (paid plans) [S-off].

### 3.2 Scaleway Transactional Email (Paris, France)

**1. Free plan.**
- "Essential: 300 per organization (Free tier), Pay As You Go", then +€0.25 per 1,000 [S-off: https://scaleway.com/en/transactional-email-tem].
- Default monthly quota of 10,000, which can be raised [S-off: https://www.scaleway.com/en/docs/transactional-email/reference-content/tem-capabilities-and-limits].
- Billed monthly for emails sent [S-off].
- It is a usage-billed cloud service, so a payment method is very likely required [A].

**2. Commercial use.** The Specific Conditions were not read [S-off exists: https://www-uploads.scaleway.com/Specific_Conditions_Transactionnal_Email_Services_v042026_3f5487a93c.pdf]. It is a B2B cloud provider [A].

**3. Branding.** No evidence of any footer [A].

**4. Paid.**
- €0.25/1,000 PAYG. Scale plan €80/month including 100,000, then €0.20/1,000 [S-off].
- At 3,000/month that is about €0.68; at 50,000 about €12.43 [A: arithmetic]. VAT not shown.

**5. SMTP/API.**
- `smtp.tem.scaleway.com`. Ports 587 (STARTTLS), 465 (SSL), 2465 (TLS), also 25/2587.
- Username is the Project ID. The password is an IAM API secret key.
- Sources: [S-off: https://www.scaleway.com/en/docs/transactional-email/reference-content/smtp-configuration/ ; https://www.scaleway.com/en/docs/transactional-email/troubleshooting/smtp-connection.md].
- There is also a REST API. No Supabase-specific guide was found; Supabase accepts any SMTP [S-off].

**6. Data and DPA.**
- "No Transactional Email data is replicated, cached, or backed up outside the European Union."
- Region fr-par only. No dedicated subprocessor for email content or metadata.
- Source: [S-off: https://www.scaleway.com/en/docs/transactional-email/reference-content/data-privacy/].
- The Scaleway DPA is on the contracts page [S-off: https://www.scaleway.com/en/contracts/].
- UK: EEA adequacy as for Brevo. No UK-specific terms found.

**7. Domain.** The domain must be added and verified with SPF and DKIM [S-off: https://www.scaleway.com/en/docs/transactional-email/how-to/configure-domain-with-transactional-email/].

**8. Approval.**
- Identity validation is required for several products [S-off: organisation-quotas page].
- A new-account lock is reported [S: https://nz.trustpilot.com/review/scaleway.com].

**9. Risks.** The TEM domain resource only exists in fr-par [S: https://github.com/scaleway/terraform-provider-scaleway/issues/2883]. Otherwise nothing sourced.

### 3.3 Resend (San Francisco, US)

**1. Free plan.**
- "Send up to 3,000 emails a month (100 per day) on our free plan" [S-off: https://resend.com/blog/new-free-tier.md].
- Terms: "You are not required to provide billing information to use the Free Tier" [S-off: https://resend.com/legal/terms-of-service].
- Domain limit on free: 1 according to a third party [S]; not confirmed.

**2. Commercial use.** The Terms extract gives usage limits but no commercial-use restriction was found [S-off]. The Acceptable Use Policy was not read in full [S-off: https://resend.com/legal/acceptable-use].

**3. Branding.** None reported [A].

**4. Paid.** Pro US$20/month for 50,000; US$35 for 100,000. No daily limit on paid plans [S: several, e.g. https://www.activepieces.com/blog/resend-pricing-2026-free-tier-plans-and-limits]. Overage figures conflict [S].

**5. SMTP/API.**
- `smtp.resend.com`, port 465. Username `resend`, password = API key.
- Sources: [S-off: https://www.resend.com/docs/send-with-supabase-smtp ; S: velog/answeroverflow].
- There is also a Supabase integration in the changelog [S-off: https://resend.com/changelog/supabase-integration].

**6. Data and DPA.**
- "Resend stores customer data in the United States" [S-off: https://resend.com/security/gdpr].
- The Ireland (eu-west-1) sending region keeps account data in the US [S-off: https://resend.com/docs/dashboard/domains/regions.md].
- The DPA applies to every account. "UK SCCs means the EU SCCs, as amended by the UK Addendum" [S-off: https://resend.com/legal/dpa ; signed copy updated 31/12/2025 at https://resend.com/static/documents/resend-dpa-signed.pdf].
- Certified under the EU-US DPF and the UK Extension [S-off: https://resend.com/changelog/data-privacy-framework-certification].

**7. Domain.** Yes. Without a domain it only sends to your own address (earlier pass, [S-off]).

**8. Approval.** Nothing found.

**9. Risks.** The Supabase port 465 issue [S]. US storage is a compliance decision for the owner.

### 3.4 Mailjet (Paris, France; owned by Sinch, Sweden)

**1. Free plan.**
- 6,000/month, 200/day, 1,000 contacts, "APIs, SMTP Relay, Webhooks".
- No credit card required at sign-up.
- Source: [S-off: https://www.mailjet.com/pricing/].

**2. Commercial use.** Terms not found.

**3. Branding.**
- A "No Mailjet Logo" feature row exists, but the extract does not say on which plan [S-off].
- Reviews say free emails carry the Mailjet logo [S: https://www.capterra.com/p/130105/Mailjet/pricing/ ; https://www.sender.net/reviews/mailjet/pricing/free-plan].
- Applicability to transactional email is unconfirmed.

**4. Paid.** Not found.

**5. SMTP/API.** Both; the relay handles transactional email [S-off: https://www.mailjet.com/products/email-api/smtp-relay]. Hostname not confirmed.

**6. Data.**
- "All your data is stored on servers within Europe (Google Cloud Platform)" [S-off: https://www.mailjet.com/security-privacy/]. This is an older page.
- The Sinch Email DPA covers Mailjet and uses SCCs [S-off: https://www.mailjet.com/legal/dpa-changelog/]. Sinch also publishes a UK IDTA Addendum document [S-off: https://sinch.com/wp-content/uploads/pdf/Part%20F%20-%20UK%20International%20Data%20Transfer%20Addendum%20(Final).pdf]; whether it applies to Mailjet was not confirmed.

**7–9.** Not found.

### 3.5 SMTP2GO (Christchurch, NZ)

**1. Free plan.**
- 1,000/month and 200/day. The free plan does not expire; sending pauses at 1,000.
- Ticket-only support after 14 days. Two team members, one webhook.
- Sources: [S-off: https://www.smtp2go.com/pricing ; https://support.smtp2go.com/hc/en-gb/articles/223087947].

**2–3.** Not found.

**4. Paid.** US$10 [S: findstack] or US$15 [S: capterra]; this conflicts.

**5.** SMTP relay (core product). The EU-only host is `mail-eu2.smtp2go.com` [S-off]. An API exists [A].

**6. Data.**
- Dedicated EU/UK service in Amsterdam, with inbound servers in London and Frankfurt. European sign-ups are placed in Amsterdam automatically.
- Account data is stored in the data centre for the account's location.
- The DPA is viewable and signable in the dashboard.
- Sources: [S-off: https://support.smtp2go.com/hc/en-gb/articles/12974008254873 ; https://support.smtp2go.com/hc/en-gb/articles/14855846048665].
- An older blog also lists Chicago and Reston storage [S-off, dated].

**7–9.** Not found.

### 3.6 Lettermint (Netherlands, Lettermint B.V.)

**1. Free plan.**
- "Starting today, you can send up to 300 emails per month with the free Developer plan — without any daily limit" [S-off: https://lettermint.co/changelog/developer-plan-now-without-daily-limit].
- 1 domain, 1 project, no card [S: https://www.gappsy.com/tools/lettermint/].

**4. Paid.**
- Starter from €10/month; volume steps from 10,000 to 1,500,000 [S-off: https://lettermint.co/pricing ; S: https://europeanpurpose.com/tool/lettermint].
- Startups can apply for free credits [S-off: https://lettermint.co/promo-codes-and-discounts/startups].

**5.** API, plus SMTP covered by the DPA definition [S-off DPA]. No Supabase guide found.

**6. Data.**
- All servers in the EU/EEA [S].
- Subprocessors include UpCloud and OVH Cloud (NL) [S-off: https://lettermint.co/nl/verwerkers].
- DPA with 90-day analytics retention [S-off: https://lettermint.co/dpa].

**Fit:** a good EU-native option for growth. The 300/month free plan is too small for the pilot unless the startup credits apply [A].

### 3.7 Mailgun (US; Sinch)

**1. Free plan.**
- "$0/mo, 100 emails/day included" [S-off: https://www.mailgun.com/pricing].
- "If you're on the Free plan without credit card information present or using your sandbox domain for testing, you're restricted to sending just to Authorized Recipients" (max 5) [S-off: https://help.mailgun.com/hc/en-us/articles/217531258].
- Free plans are limited to 1 user [S-off].

**4. Paid.** Basic from US$15/month, 10,000/month, no daily limit [S-off]. Overage figures conflict [S].

**6. Data.**
- "Self-serve sign-up offers the US or EU region"; EU API `api.eu.mailgun.net` [S-off: https://www.mailgun.com/regions].
- A Spanish page lists EU support only on paid plans (Foundation and above) [S-off, possibly outdated]. This is a conflict.
- The DPA defines and uses the UK Addendum and the 2021 SCCs [S-off: https://www.mailgun.com/fr/legal/dpa/].

**Fit:** a card is needed to send to real users; EU on free is uncertain; costs more than Scaleway at growth.

### 3.8 MailerSend (MailerLite group)

- **Free plan:** 500/month, 100/day [S-off: https://www.mailersend.com/help/plans-features-and-limits].
- **Card:** "requires entering card details … you won't be charged" [S-off: https://www.mailersend.com/pricing]. This conflicts with a startup page saying "no credit card needed" for a trial domain [S-off].
- **Branding:** "Free plan accounts will have the branded attribution message 'Delivered with MailerSend' added to all HTML, SMTP and templated emails" [S-off: plans-features-and-limits]. **This is disqualifying for auth emails, in my view [A].**
- **Paid:** Hobby about US$7/month [S].
- **DPA:** UK Addendum (version B1.0) defined; the DPA is part of the Terms of Use [S-off: https://www.mailersend.com/legal/data-processing-addendum]. Hosting location not found.
- **Decision:** drop.

### 3.9 Postmark (ActiveCampaign, US)

- **Free plan:** Developer, 100 emails/month, never expires, no overages [S-off: https://postmarkapp.com/pricing].
- **Paid:** Basic US$15/month for 10,000 [S-off].
- **Data:** primary data at a Chicago-area data centre plus AWS; "no current plans" to add EU servers [S-off: https://postmarkapp.com/euprivacy].
- **DPA:** includes SCCs [S-off: https://postmarkapp.com/support/article/1218-gdpr-faq]. UK Addendum not found.
- **Decision:** drop for the pilot (free tier far too small) and for growth (US-only, dearer).

### 3.10 Amazon SES (London, eu-west-2)

**1. Free tier.** "As of July 21, 2026, the SES-specific free tier … is no longer available for new customers" [S-off: https://aws.amazon.com/blogs/messaging-and-targeting/introducing-amazon-simple-email-service-ses-pricing-plans/]. New accounts get general AWS credits instead [S-off].

**4. Paid.**
- New accounts start on the Essentials plan, about US$0.16/1,000 [S: https://dev.to/mr_manushukla/...].
- À la carte from US$0.10/1,000 [S-off: https://aws.amazon.com/ses/pricing/].
- London-specific rates not found.

**6. Data and DPA.**
- AWS Service Terms incorporate the AWS UK GDPR Addendum to the DPA [S-off, historical page: https://aws.amazon.com/service-terms/historical/].
- Sub-processor list names Amazon Data Services UK Limited for London [S-off: https://aws.amazon.com/compliance/sub-processors/].

**8. Sandbox.**
- 200 messages/day, verified recipients only, until production access [S-off: https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html].
- Requests are reviewed by Trust & Safety (initial response within 24 h); denial emails often give no reasons [S-off].
- Sandbox status is per region.

**Fit:** growth-stage only. It needs an AWS account and card, a production request, and bounce/complaint handling built by us [A].

### 3.11 Zoho ZeptoMail (Zoho, India; EU DC)

- **Free:** "1 free credit with 1 month validity … 10,000 emails with a cap of 100 emails per day" [S-off: https://help.zoho.com/portal/en/kb/zeptomail/faqs/payment/articles/what-is-the-duration-for-my-credits]. **This is a trial, not a permanent plan.**
- **Paid:** US$2.50 per 10,000 credits [S-off: https://www.zoho.com/zeptomail/]. The currency appears as € in one UK review [S]. Paid credits are valid for 6 months.
- **Restrictions:** purchase only after account review [S-off]. Transactional only, no bulk [S-off].
- **Data:** the region depends on the sign-up domain; EU = zeptomail.zoho.eu [S-off: https://www.zoho.com/zeptomail/gdpr.html].
- **DPA:** not found.

### 3.12 Mailtrap (Railsware)

- **Free:** 4,000/month (quota shared between sending and receiving), 150/day, 1 domain, 3-day logs, no overage [S-off: https://docs.mailtrap.io/account-and-organization/billing/plans].
- **Data:** the DPA has an "EU Data Region Addendum" for accounts registered in the EU region [S-off: https://mailtrap.io/dpa/]. An older help article says US hosting (AWS us-east-1) and "EU-based data storage in 2026" [S-off, older].
- **DPA conflict:** one pricing extract lists a DPA only on the custom/sales tier [S-off].
- **Fit:** a plausible free pilot option with an EU region, but too many unknowns.

### 3.13 Elastic Email (Canada)

- **Free:** 100/day, no expiry [S-off: https://elasticemail.com/compare/sendgrid-alternative].
- **Branding:** "Elastic Email branding" on free [S: https://www.sender.net/reviews/elastic-email/pricing/free-plan].
- **Paid:** Email API Starter US$19/month for 50,000 [S-off: https://help.elasticemail.com/en/articles/3331811-elastic-email-pricing-plans].
- **Data:** data centres in the US, Canada and EU [S-off: Security and Compliance Handbook, Nov 2025]. Per-account region unclear. DPA page dated 2018 [S-off].
- **Decision:** drop for the pilot (100/day, branding). It is cheap at 50k but the region is unclear.

### 3.14 SendGrid (Twilio, US)

- Free plan retired from 27/05/2025; 60-day trial [S-off: https://www.twilio.com/en-us/changelog/sendgrid-free-plan].
- Essentials US$19.95/month; Pro US$89.95/month [S-off: https://www.twilio.com/en-us/products/email-api/pricing].
- EU data residency on Pro/Premier only [S].
- **Decision:** drop: no free plan, and EU residency costs at least US$89.95/month.

### 3.15 Not researched in depth

- **Sweego** (France): about 100/day free, from €10/month; sources conflict [S: https://europeanpurpose.com/tool/sweego].
- **Nuntly** (France, vendor claims only).
- **EmailLabs** (Poland): 9,000/month free claimed [S: https://ahasend.com/blog/best-european-email-apis-2026.md].

Worth a look if Brevo and Scaleway both fail.

---

## 4. Legal background (UK GDPR)

- **UK→EEA:** the EEA is covered by UK adequacy regulations. The ICO says no new arrangements are needed [S-off: https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/international-transfers/adequacy-regulations/is-the-restricted-transfer-covered-by-adequacy-regulations ; https://cy.ico.org.uk/for-organisations/data-protection-and-the-eu/overview-data-protection-and-the-eu]. EU-hosted providers (Brevo, Scaleway, Mailjet, Lettermint, SMTP2GO-EU) therefore need only an Article 28 DPA, not an IDTA or UK Addendum, for the UK→EU leg [A, based on that guidance]. Any onward transfers out of the EEA by the provider still matter.
- **UK→US:** this needs the UK Extension to the DPF (if the provider is certified) or the UK Addendum/IDTA (Resend has both [S-off]).
- **2026 changes:** the Data (Use and Access) Act 2025 changes the test to "not materially lower" [S: https://www.kennedyslaw.com/en/thought-leadership/article/2026/the-ico-s-2026-updated-international-transfer-guidance-decoding-the-new-uk-regime]. Have this checked by whoever owns compliance.

---

## 5. What the owner must decide or do

**Signing up, adding a card or paying needs the owner's explicit approval and a BUDGET.md entry.**

1. **Domain.** Every realistic option needs a domain we control, with DNS access. Is there one already, or must one be bought? Buying one is paid spend.
2. **DNS records.** Add the provider's SPF include, DKIM keys and (recommended) a DMARC record, and the return-path/CNAME records where needed. This is an external configuration change that needs permission.
3. **Data location policy.** Choose one:
   - EU/UK-only: Brevo, Scaleway, Mailjet, Lettermint, SMTP2GO-EU.
   - US storage acceptable under DPF UK Extension / UK SCCs: Resend, Postmark.
4. **Branding.** If Brevo's free plan footer turns out to apply to auth/transactional emails, is "Sent with Brevo" acceptable during the pilot?
5. **Card on file.** Is a card acceptable even when spend is about £0–£1/month? This applies to Scaleway, Mailgun (to send to real users) and MailerSend.
6. **DPA.** Accept or sign the provider's DPA:
   - Brevo: part of the terms.
   - Scaleway: contracts page.
   - Resend: automatic.
   - SMTP2GO: sign in the dashboard.
   Record it in COMPLIANCE_CHECKLIST.md, and add the provider to the subprocessor list and privacy notice.
7. **Supabase configuration.** Enabling custom SMTP and raising the Auth email rate limit (default 30/hour) changes the remote Supabase project's settings, so it needs owner permission.
8. **Verification.** To get [V] facts, either:
   - allow these hosts in the session network: brevo.com, help.brevo.com, developers.brevo.com, scaleway.com, resend.com, mailjet.com, smtp2go.com, lettermint.co, supabase.com, ico.org.uk; or
   - read the key pages by hand.
   The most important pages to read:
   - Brevo branding: help article 209429285, plus a test send.
   - Brevo Terms Appendices 3 and 7.
   - Scaleway TEM Specific Conditions PDF and DPA.
   - Resend DPA and Acceptable Use Policy.
   - Supabase auth-smtp page.

---

## 6. Facts I could not verify, or found conflicting

**Brevo**
- Whether the "Sent with Brevo" footer is added to **transactional/SMTP** emails on the free plan.
- Whether Brevo's DPA contains UK Addendum or UK-specific wording.
- The GBP price of Brevo Starter, VAT, and the Brevo price at 20k–50k transactional emails a month.
- Whether Brevo SMTP activation is still manual (third-party source only).

**Scaleway**
- Scaleway TEM commercial terms (Specific Conditions not read), whether a card is needed for the 300 free emails, and new-account sending restrictions.

**Resend**
- The free-plan domain limit.
- Whether the free plan has any commercial-use restriction in the AUP.

**Mailjet**
- Whether the logo applies to transactional email on the free plan, the commercial-use terms, the SMTP hostname, and the cheapest paid price.

**Mailgun**
- Whether the EU region is available on the free plan (Mailgun sources conflict).
- Whether the free plan is permanent or a trial (a third party calls it a trial; Mailgun's page lists a $0 plan).

**MailerSend**
- Whether a card is required (official pages conflict).
- MailerSend hosting location.

**Other providers**
- SMTP2GO paid price (US$10 vs US$15 conflict) and whether free-plan emails are branded.
- Lettermint SMTP on the free plan and whether a card is needed (third-party only).
- Mailtrap: whether a DPA is available below the custom tier (extracts conflict), and when the EU region was released.
- ZeptoMail: whether a card is needed for the trial credit, and DPA availability.
- Amazon SES London-region prices; whether the AWS UK GDPR Addendum wording is current (the extract came from a historical page).
- Elastic Email: account-level data region and a current DPA.
- Sweego, Nuntly and EmailLabs: none verified.

**Supabase**
- The exact current default custom-SMTP rate limit (30/hour on the auth-smtp page versus "30 new users per hour" on the production checklist).

**Everywhere**
- VAT treatment for UK business customers (reverse charge or not) for any provider.

---

## 7. How to reach [V]

- Provider websites (at least brevo.com and resend.com) are still blocked by this session's network. The DNS failure means the host is not in the allowed list.
- The extracts gathered here are much more specific than the first pass (direct quotes from official help, terms and DPA pages). They are still not [V].
