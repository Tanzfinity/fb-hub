> **Pilot version 1.0** · Last updated 30/12/2026

# Cookies and storage notice

This notice explains the cookies and similar technologies that Taventra Hub ("we", "us") stores on or reads from your phone, tablet or computer. "Similar technologies" here means your browser's local storage, a service worker, a notification (push) subscription, and reading your device's location when you clock in.

## In short

- We use only what is needed to **sign you in**, **remember a few display choices**, **keep records you make offline until they can be sent**, and **deliver notifications you turn on**.
- We do **not** use analytics, advertising or tracking cookies, and no other company puts cookies on our site.
- Because everything we use falls within the exceptions in the law, we do not show a cookie consent banner. You can still say no to the display choices (see "Your choices").

## Important: how long you stay signed in

When you sign in, we store a sign-in cookie on that browser. How long it lasts depends on a choice you make on the [sign-in page](/sign-in):

- **If you do not tick "Keep me signed in"**, the sign-in cookie lasts **only until you close your browser**. You will need to sign in again next time.
- **If you tick "Keep me signed in"**, the sign-in cookie lasts **30 days**, and the 30 days start again each time you use Taventra Hub. We also store a small cookie called `fbhub-remember` to remember that you made this choice.

**Why offer this?** Many people use Taventra Hub on their own phone at the start of each shift. Staying signed in means they do not have to type a password every time they clock in or check the rota. On a shared device you can leave the box unticked. Sensitive areas such as HR and pay also ask for two-step sign-in.

**How to remove them: sign out.** Open your account menu (your initials, top right), or on your phone under **More**, and choose **Sign out**. This deletes the sign-in cookie and the `fbhub-remember` cookie from that browser, and also ends your sessions on your other devices. You can also delete them by clearing this site's cookies in your browser settings.

**On a shared device** (for example, a tablet in the kitchen), do not tick "Keep me signed in", and always sign out when you finish. Signing out also turns off notifications on that device.

## What we store and why

The law that covers this is the Privacy and Electronic Communications Regulations 2003 (PECR), regulation 6 and Schedule A1. The last column says which exception in Schedule A1 we rely on.

### Cookies

| Name | Provider | What it does | Exception (PECR Schedule A1) | How long |
|---|---|---|---|---|
| `sb-ydqcnuypokrdcpplzaie-auth-token` (large values are split into `sb-ydqcnuypokrdcpplzaie-auth-token.0`, `.1` and so on) | Taventra Hub (first party), set using the sign-in library from our database provider, Supabase | Keeps you signed in and proves to our servers who you are on each page. Also used when a personal link opens a demo; it then lasts 30 days | Strictly necessary: automatic authentication of the user (para 4(2)(e)(i)) | Until you close your browser. If you ticked "Keep me signed in": 30 days, renewed each time you use Taventra Hub. Deleted when you sign out (see above) |
| `fbhub-remember` | Taventra Hub (first party) | Remembers that you ticked "Keep me signed in", so your sign-in cookie is kept for 30 days instead of until you close your browser. It contains only the value "1". Your browser's scripts can read it | Strictly necessary: automatic authentication of the user, as part of the sign-in you chose (para 4(2)(e)(i)) | 30 days, renewed together with the sign-in cookie. Deleted when you sign out. Only set if you tick "Keep me signed in" |
| `fbhub-session-new` | Taventra Hub (first party) | Set for a moment when you sign in, so that our server can store your sign-in cookie in the right way for the time you chose. It contains only the value "1". Your browser's scripts can read it | Strictly necessary: automatic authentication of the user, as part of signing in (para 4(2)(e)(i)) | Removed when the next page opens; 1 hour at most |
| `fbhub-demo-link` | Taventra Hub (first party) | Set only when you open the personal link of a demo: it carries the link through the few steps until your demo is open. Your browser's scripts cannot read it | Strictly necessary: authentication of the user, as part of opening the demo you asked for (para 4(2)(e)(i)) | 1 day |
| `sb-ydqcnuypokrdcpplzaie-auth-token-code-verifier` (and related `…-code-verifier` cookies) | Taventra Hub (first party), Supabase sign-in library | A one-time security code that completes sign-up, email confirmation and password reset links securely | Strictly necessary: protecting information and secure authentication (para 4(2)(a) and (e)(i)) | Removed or replaced when the sign-up or reset is completed. If you abandon the process, it is removed when you close your browser |
| `fbhub-property-` followed by your workspace's ID | Taventra Hub (first party) | Remembers which of your business's sites (properties) you chose to work in, so you see that site's information. One per workspace. It contains only the site's ID. Your browser's scripts cannot read it | Website functionality in line with your preference (para 6) | 365 days from when you last chose a site. It is not removed when you sign out |
| `fbhub-scope-` followed by your workspace's ID | Taventra Hub (first party) | Remembers that you chose **All properties** on the Overview, so the Overview adds up all your sites. One per workspace. It contains only the word "all". Your browser's scripts cannot read it | Website functionality in line with your preference (para 6) | 365 days from when you last chose All properties. It is set only when you choose All properties and removed when you choose one site |
| `fbhub-header-bg` | Taventra Hub (first party) | A fallback for the background you chose for the top of your Overview page, used only until your choice is saved to your account. Saving a choice now stores it in your account (so it follows you to any device) and deletes this cookie | Appearance and functionality in line with your preference (para 6) | Until you next save a background, at most 1 year |

### Local storage (stored by your browser, no expiry date)

Local storage items stay until they are removed by the app or you clear this site's data. They are never sent to us automatically.

| Name | Provider | What it does | Exception (PECR Schedule A1) | How long |
|---|---|---|---|---|
| `fbhub-theme` | Taventra Hub (first party) | Remembers if you chose **Dark** or **System** colours. Nothing is stored while you use the standard Light colours | Appearance and functionality in line with your preference (para 6) | Until you choose Light (which deletes it) or clear site data |
| `fbhub-sidebar` | Taventra Hub (first party) | Remembers that you collapsed the side menu. Nothing is stored while the menu is open | Appearance and functionality (para 6) | Until you open the menu again (which deletes it) or clear site data |
| `fbhub-nav-groups` | Taventra Hub (first party) | Remembers which groups of the side menu (such as Safety or People) you have opened. It is written only when you open or close a group, and stores true (open) or false (closed) for each group you have opened or closed | Appearance and functionality in line with your preference (para 6) | Until you clear site data |
| `taventra.recent.<business ID>` | Taventra Hub (first party) | Remembers the last five menu pages you opened in that business, so the search box can offer them. It is written when you open a menu page and stores only the page addresses, in this browser | Functionality you asked for (para 6) | Until you clear site data |
| `rota.statsOpen` | Taventra Hub (first party) | Remembers that you opened the statistics panel on the rota page. Nothing is stored while the panel is closed | Appearance and functionality (para 6) | Until you close the panel (which deletes it) or clear site data |
| `fbhub.outbox.v1.`, `fbhub.fs-outbox.v1.` and `fbhub.audit-outbox.v1.`, each followed by your user ID | Taventra Hub (first party) | If you lose your connection while filling in a checklist, a food safety record or an audit, your entries are kept on the device and sent when the connection returns, with the time you made them. One list per person. They contain the entries you made | Strictly necessary: keeping a record of information you entered into the service (para 4(2)(e)(ii)) | Deleted as soon as the entries are sent. If they cannot be sent, until they are sent or you clear site data |

### Notifications (service worker and push subscription)

These are created **only if you turn on notifications** in Taventra Hub and your browser asks for, and gets, your permission.

| Name | Provider | What it does | Exception (PECR Schedule A1) | How long |
|---|---|---|---|---|
| Service worker `/sw.js` | Taventra Hub (first party) | A small script your browser keeps so it can show a Taventra Hub notification even when the app is closed. It shows notifications only; it does not store pages or other data | Strictly necessary for the notification service you asked for (para 4) | Until you clear site data. Turning notifications off stops them, but the browser may keep the inactive script |
| Push subscription | Your browser and its push service (for example Google for Chrome, Apple for Safari, Mozilla for Firefox). A copy of the address and keys is stored on our servers | The address your browser's push service gives us to deliver notifications to this device. Notifications are encrypted, so the push service cannot read them, and contain only a short title and a link | Strictly necessary for the notification service you asked for (para 4) | Until you turn notifications off, sign out on that device, or the push service ends it |

### Device location (read, not stored on your device)

| What | Provider | What it does | Exception | How long |
|---|---|---|---|---|
| Your device's location, read once through your browser | Taventra Hub (first party) | Only when you press **clock in** or **clock out** (if your employer uses this), to check you are at work. Never read at any other time or in the background | Strictly necessary for the clock-in service you are using, as set up by your employer (para 4). Your browser also asks your permission | Nothing is stored on your device. The reading is saved with your time record in your employer's workspace; your employer's staff privacy notice explains how long |

### What we do not use

- No analytics or statistics tools.
- No advertising or social media cookies or pixels.
- No cookies or storage from other companies on our pages.
- The check on our request-access form runs a short calculation in your browser but stores nothing on your device.

## Your choices

**Display choices (theme, side menu, open menu groups, rota statistics panel, chosen site, All properties).** The law lets us store these without asking first, as long as we tell you and give you a simple, free way to say no. To stop them:

- **Theme:** choose **Light**. This deletes the stored setting, and nothing more is stored while Light is selected.
- **Side menu:** open the menu. This deletes the stored setting.
- **Open menu groups:** clear this site's data in your browser. This deletes the stored setting, and the menu then shows only the group of the page you are on.
- **Rota statistics panel:** close the panel. This deletes the stored setting.
- **Chosen site and All properties:** clear this site's cookies in your browser. This deletes the stored choices, and you will then see your first site by default. Choosing one site removes the All properties setting.
- **All display choices at once:** clear this site's cookies and site data in your browser. This also signs you out.

**Sign-in (including the "Keep me signed in" choice), offline records and notifications** are needed for the service you are using, so there is no switch to refuse them while you use it. You control them by signing out, turning notifications off, or clearing this site's data. If you clear site data while you have unsent offline records, those records will be lost.

**Your browser settings** let you see and delete cookies and site data at any time. Blocking all cookies will stop you signing in.

## If this changes

If we ever want to add analytics, we will:

- update this notice and our [privacy notice](/legal/privacy-notice) **before** we start;
- only use a tool that counts how the service is used in order to improve it, does not share the information except with a provider helping us do that, and does not fingerprint your device;
- tell you clearly and give you a simple, free switch to say no that actually stops the counting.

If a tool did anything more than that (for example, advertising, or following you across other websites), we would ask for your consent first and would not switch it on until you agreed.

## Contact

Questions about this notice: {{EMAIL}}. Our [privacy notice](/legal/privacy-notice) explains your rights and how to complain, including to the Information Commission.

---

## Drafting notes (remove before publishing)

### Sources
- PECR reg. 6 (substituted 05/02/2026) and Schedule A1: consent (para 2), transmission (3), strictly necessary with examples incl. 4(2)(a) protecting information, 4(2)(c) fraud, 4(2)(e)(i) automatic authentication and (ii) record of selections or information entered (no information/objection condition), statistical purposes (5: information + simple free objection; emitted-data collection excluded), appearance/functionality (6: information + simple free objection). [V] — https://www.legislation.gov.uk/uksi/2003/2426/regulation/6; https://www.legislation.gov.uk/uksi/2003/2426/schedule/A1 (cookies_pecr.md)
- ICO strictly necessary "essential … without it the service couldn't be provided on a technical level", judged from the user's point of view; the authentication example is "for the duration of their visit"; persistent cookies "may in some cases" be exempt but "the user must be given sufficient information in a prominent location". [V] — https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/what-are-the-exceptions/ (verification_ico.md §4, accessed 05/12/2026)
- ICO appearance examples: language selection, OS theme/dark mode, fonts, responsive design; a simple means to object is required — "If someone does object, you must stop storing or accessing information on their device"; "You must not solely rely on browser settings". No "font size" example (earlier note corrected). [V] — same page
- ICO: local storage is in scope; you must give clear information about technologies, purposes, third parties and duration, and "must" where personal data is involved; durations must be proportionate and justified; localStorage may have no expiry — consider removing objects automatically. [V] — https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/what-are-storage-and-access-technologies/; https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/how-do-we-comply-with-the-pecr-rules/
- "You must not pre-enable non-exempt storage and access technologies" — no ICO sentence requires a banner where only exempt items are used. [V] — same page. Online advertising is never exempt. [V]
- Service workers and web push are not named in the ICO pages read; treated as in scope by reg. 6's technology-neutral wording. [A]
- Supabase cookie name `sb-<project_ref>-auth-token`. [V] — https://supabase.com/docs/guides/auth/server-side/creating-a-client. Supabase advises against short Max-Age ("degraded user experience"). [V] — https://supabase.com/docs/guides/auth/server-side/advanced-guide

**Code checked on 05/12/2026** [V]
- `@supabase/ssr` 0.12.7 `DEFAULT_COOKIE_OPTIONS = { path: "/", sameSite: "lax", httpOnly: false, maxAge: 400 days }` (node_modules …/@supabase/ssr/dist/main/utils/constants.js); chunking into `.0`, `.1`; code-verifier cookies (`<storageKey>-code-verifier`, `-flows-code-verifier`, `-flow-<id>-code-verifier`) written with the same options (dist/main/cookies.js). The app does not override cookie options (`src/lib/supabase/client.ts`, `server.ts`, `proxy.ts`). Session cookie is refreshed in `src/proxy.ts` → `updateSession()`.
- PKCE/OTP flows used: `signUp`, `resetPasswordForEmail` (`src/app/(auth)/actions.ts`), `exchangeCodeForSession` / `verifyOtp` (`src/app/auth/confirm/route.ts`); the link of a demo (`src/app/demo/open`).
- Sign-out: `supabase.auth.signOut()` (default scope `global`) after removing the device's push subscription (`src/app/(auth)/actions.ts`, `src/components/push/sign-out-form.tsx`). Property cookie and local storage are **not** cleared on sign-out.
- `fbhub-property-<organisationId>`: httpOnly, SameSite=Lax, Secure in production, max-age 365 days (`src/core/property-actions.ts`, `src/core/properties.ts`).
- `fbhub-theme`: removed for "light", set for "dark"/"system" (`src/components/app-shell/theme-switch.tsx`; read early in `src/app/layout.tsx`).
- `fbhub-scope-<organisationId>`: value `all`, httpOnly, SameSite=Lax, Secure in production, max-age 365 days; set only when All properties is chosen, deleted when one property is chosen (`src/core/property-actions.ts`, `src/core/properties.ts`). [V] 06/12/2026
- `fbhub-nav-groups`: written only when a menu group is opened or closed, inside `try/catch` (`src/components/app-shell/nav-groups-store.ts`). [V] 06/12/2026
- `taventra.recent.<organisationId>`: up to five menu page paths, written when a page that is in the menu opens, read when the jump box gets focus, all inside `try/catch` (`src/components/app-shell/recent-pages.ts`, `recent-page-tracker.tsx`). [V] 17/12/2026
- `fbhub-sidebar`: set to "collapsed", removed on expand (`src/components/app-shell/shell-controls.tsx`).
- `fbhub-header-bg`: cookie, value one of the nine background IDs, Path=/, SameSite=Lax, max-age 1 year. Since part 2 (09/12/2026) nothing writes it: saving in the background picker stores the choice in `public.header_backgrounds` and clears the cookie (`clearHeaderBackgroundCookie()`, Max-Age=0); the server reads it only when the person has no saved row (`src/app/app/[orgSlug]/_dashboard/header-background.ts`). [V] 09/12/2026
- `rota.statsOpen`: set to "1"/"0", never removed (`src/modules/rota/components/rota-board.tsx`).
- Outbox prefixes `fbhub.outbox.v1.`, `fbhub.fs-outbox.v1.`, `fbhub.audit-outbox.v1.` + user ID; key removed when empty (`src/lib/outbox.ts`, `src/modules/{daily-operations,food-safety,audits}/outbox.ts`).
- Service worker `/sw.js` registered only in `PushToggle.turnOn()` after `Notification.requestPermission()`; "push notifications only (no caching)" (`public/sw.js`); turning off unsubscribes but does not unregister the worker (`src/components/push/push-toggle.tsx`).
- Geolocation read once per clock action, `maximumAge: 0` (`src/modules/time/components/geo.ts`).
- No `sessionStorage`, IndexedDB, Cache Storage, analytics, advertising or third-party scripts found in `src/`; no next-intl locale cookie (no next-intl middleware).

### Open points (owner decisions)
1. **400-day sign-in cookie [owner decision].** The ICO example of exempt authentication is session-length; a persistent cookie needs prominent information and a justified duration. Options: (a) keep 400 days with the prominent explanation above and a written justification (current draft); (b) set a shorter `cookieOptions.maxAge` (for example 30–90 days) in the three Supabase clients; (c) add a "Keep me signed in on this device" choice at sign-in, with a session-length cookie when unticked (useful for shared kiosk devices). Also show a one-line note at sign-in ("You'll stay signed in on this device until you sign out, for up to 400 days"). Also check the Supabase Auth session settings (time-box/inactivity), which could shorten real session life. [V] ICO wording / [A] options
2. **Theme, sidebar, rota panel objection [TO BUILD].** Theme and sidebar already stop storing when the user returns to the default. `rota.statsOpen` stores "0" instead of removing the key: change it to remove the key on close, or include it in a "don't remember my display settings" switch. Add a short link to this notice near the theme switch. [V] code / [A] fix
3. **Property cookie classification and duration.** Drafted under para 6 (functionality preference), because the service still works without it (it falls back to the first site), which fails the ICO's "couldn't be provided on a technical level" test. It could arguably be para 4(2)(e)(ii) (record of selections). Either way: provide a way to object [TO BUILD], justify or shorten the 365-day life, and consider deleting it on sign-out (shared devices). [A]
4. **Shared devices.** Outbox entries and the property cookie survive sign-out. SECURITY.md §5 says to clear offline data on sign-out; the outbox is per user, but a shared device keeps another person's unsent entries. Consider warning before sign-out if unsent entries exist. [A]
5. **Location access.** Reading the Geolocation API is likely "gaining access" to information in terminal equipment. Drafted as strictly necessary for the clock-in service as configured by the employer, plus the browser permission prompt (which may also be consent signified through browser settings under para 2). Whether "strictly necessary from the user's point of view" fits an employer-mandated check needs the solicitor's view. [A]
6. **Verify on the live site.** Open the production site in browser developer tools and confirm the exact cookie names, chunking, durations and that no other cookies appear (for example Vercel preview-protection or toolbar cookies, which should only appear on preview deployments). Fill in [PROJECT REF]. [A]
7. **Service worker clean-up.** Consider unregistering `/sw.js` when notifications are turned off, so the statement "until you turn notifications off" can cover both. [A]
8. **Analytics.** If ever added (for example Vercel Web Analytics or Plausible), check how the tool collects data (fingerprinting falls outside para 5), put processor terms in place, add a row here, update the privacy notice and COMPLIANCE_CHECKLIST 1.14, and build a working opt-out before enabling. Any cost needs owner approval. [V] para 5 / [A]
9. **Turnstile.** If Cloudflare Turnstile is added to request-access (SECURITY.md §1e suggests it), add it as a third-party row (likely para 4(2)(c) fraud prevention) after checking Cloudflare's terms. [A]
10. **Placement.** Link "Cookies and storage" from the footer of public pages, the sign-in page, Account settings and the push toggle. No consent banner is needed while all items stay within the exceptions. [A]
11. **Vercel plan.** The privacy notice's transfer wording assumes Vercel Pro; publish both together only after the move. [V]

### Decisions applied 05/12/2026 (owner)

- 05/12/2026: Operator named as Tanzfinity LTD; privacy email replaced with {{EMAIL}}.
- 05/12/2026: Sign-in cookie changed in the app today (`src/lib/supabase/session-cookie.ts`): `sb-ydqcnuypokrdcpplzaie-auth-token` (and `.0`, `.1` chunks) now lasts only until the browser is closed, unless the person ticks "Keep me signed in" on the sign-in page, in which case it lasts 30 days and is renewed each time they use Taventra Hub. New first-party cookie `fbhub-remember` (value "1", 30 days, renewed with the sign-in cookie, not HttpOnly) records that choice; signing out removes both. The prominent sign-in section and the cookie table were rewritten; all 400-day text was removed. Both cookies are treated as strictly necessary (automatic authentication, para 4(2)(e)(i)). Open point 1 is resolved by option (c).
- 05/12/2026: Code-verifier cookies are written through the same cookie options, so without "Keep me signed in" they are now browser-session cookies too; the table says they are removed when the browser is closed if the flow is abandoned. Check on the live site (open point 6).
- 05/12/2026: [PROJECT REF] filled in as `ydqcnuypokrdcpplzaie`; the workspace-ID and user-ID name patterns are now described in words rather than with bracket placeholders.
- 05/12/2026: `rota.statsOpen`: closing the panel now deletes the setting (`rota-board.tsx` removes the key on close), so the TO BUILD note was removed and "Your choices" says closing the panel deletes it (open point 2 closed for this item).
- 05/12/2026: The other TO BUILD items now describe what works today: choosing Light removes `fbhub-theme`; expanding the menu removes `fbhub-sidebar`; clearing this site's cookies removes the property cookie; clearing cookies and site data removes all display choices (and signs the person out). A "forget my chosen site" option and a single display-settings switch are still not built (open point 3 and the earlier switch idea remain open; add them to "Your choices" when built).
- 05/12/2026: References to "drafting note 3" and "drafting note 5" were removed from the table; those notes remain below. "Last updated" line removed from the body (the header carries the date); links updated to the final site paths.
- 25/12/2026: The owner confirmed that Tanzfinity LTD is **not registered yet**, so the page names only Taventra Hub: no company name, number, "registered in England and Wales" or registered office. The address stays as a postal address. When the company is incorporated, put its details back (`docs/LAUNCH_REMINDERS.md` §1a; earlier wording in git before this date).
