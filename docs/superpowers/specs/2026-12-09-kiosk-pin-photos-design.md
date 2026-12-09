# Clock-in tablet: PIN pad, unique PINs and clock photos — design

Owner request 09/12/2026. Status: **approved by the owner 09/12/2026** with the manager-can-see-PIN correction; tablet mock-up to be shown before building.

## Why

Stop staff clocking in for each other on the shared tablet (owner, 09/12/2026). Today the tablet lists every active person's first name and initial; anyone can tap a colleague and, if they know that colleague's self-chosen PIN, clock them in. The owner wants no names on screen, a unique PIN issued by the system, and a live photo at every clock action so a manager can see who was really there.

## Goals

1. The tablet's start screen shows only the business and property name, the time and a large number pad centred on the screen. **No names.**
2. A person types their **4-digit PIN**. Only then does the tablet show their name (first name and initial) and the actions that fit their current state (clock in; start break; end break; clock out).
3. Every clock in, break start, break end and clock out takes a **live photo** with the tablet's front camera.
4. If no photo can be taken (no camera, permission refused, camera error, upload failed), **the clock action still counts** and the timesheet line is marked **"No photo"** for the manager (owner, 09/12/2026).
5. PINs are **created by the system**, 4 digits, **unique within the business**, given to the person during onboarding. Staff no longer choose their own.
6. Managers who can approve timesheets (`time.manage`, within their properties) see the photos beside the timesheet line; the person can see their own. Photos are compared **by eye**.
7. Photos are deleted automatically after **60 days** (my proposal; owner to confirm with this document).

## Non-goals

- **No face recognition or automatic matching.** That would be biometric data (special category under UK GDPR) and needs a far higher bar. Photos are only shown to people.
- No change to the QR-code method (staff's own phones), except that it is unaffected.
- No new hardware, apps or paid services. Any tablet with a browser and front camera.

## Anti-goals (failure even if it "works")

- A name list, partial name or initials visible before a correct PIN.
- A photo reachable by anyone without signing in, by another business, or by a manager outside the person's properties.
- Clocking blocked because the camera failed.
- Photos kept indefinitely, or the free storage plan filling up silently.

## Approaches considered (owner chose A, 09/12/2026)

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | The database gives the tablet a **one-time photo ticket** with each clock action; the tablet sends the photo and ticket to a small **Supabase Edge Function**, which checks the ticket and saves the photo to a private storage bucket. | One new Edge Function to deploy (needs owner permission at deploy time). The storage key stays a Supabase secret, never in the app. Photos use file storage, not the database. |
| B | Store photos as bytes in a database table. | Simplest, but roughly 300 MB at 30 staff × 60 days (estimate) against the free database's space; slows backups. |
| C | Tablet uploads straight to storage. | Storage would have to accept anonymous uploads; breaks the "nothing to anon unless deliberately public" rule; open to junk uploads. |

## Design

### PINs

- **Issued by the system.** A new definer function creates a 4-digit PIN for a membership, unique among that business's active PINs, never a weak one (all the same digit, 1234, 4321, 0123 and similar sequences). Called when a person joins (invitation accepted or added by a manager) and by a manager's **"Issue a new PIN"** button on the person's profile.
- **Existing PINs are replaced.** A one-off step gives every active member of every business with time & attendance a new unique PIN; the old self-chosen PINs stop working. Each person sees theirs on their Clock in page; managers are told to let the team know (no email is sent — there is no email provider yet).
- **Seeing the PIN (owner correction 09/12/2026).** The person can see their own PIN on their Clock in page whenever signed in. **Managers who can manage time (`time.manage`) for the person's property can also see the PIN at any time**, from the person's profile, so a forgotten PIN can be read out without issuing a new one. Each time a manager reveals a PIN it is recorded (who, whose, when) in the audit log; the PIN itself is never logged. The onboarding page shows the step "Tell {name} their clock-in PIN".
- **Storage (builder's detail, my call).** A keyed hash for lookup and the uniqueness rule (unique index on organisation + hash), plus the PIN encrypted with Vault so the person can see it — the same Vault approach as HR data. Never logged, never in plain text in a table.
- **Self-set PIN removed.** `set_clock_pin` (staff choosing their own) is withdrawn.
- **Wrong PINs.** The tablet cannot know who is guessing, so lockout is **per tablet**: after 5 wrong PINs in a row it pauses for 2 minutes and shows a countdown. Every wrong attempt is counted in the database, not the browser.

### Tablet screens

1. **PIN pad** (start): business and property name, the time, four PIN dots, a large 3×4 number pad (1–9, clear, 0, delete) centred, keys at least 72 px. No names, no list.
2. **Recognised**: "Hi Anna N." with only the actions that fit (out → Clock in; in → Start break, Clock out; on break → End break). A small live camera preview so the person can see themselves. Cancel returns to the pad. Times out to the pad after 20 seconds.
3. **Done**: "Clocked in at 08:58" with the photo thumbnail or "No photo taken", then back to the pad after a few seconds.
- The camera is asked for once when the tablet page loads (the browser remembers the answer for that site). If refused or missing, screens still work and every action is marked "No photo".
- The PIN is checked twice: once to show the name (screen 2), once with the action, so nothing can be done without it.

### Photo flow (approach A)

1. Tablet → `kiosk_clock(token, pin, action, …)` (definer, anon via the tablet's secret link, as today). It records the clock event and returns the result plus a **photo ticket**: random, stored hashed, tied to that one event, valid for 2 minutes, usable once.
2. The tablet takes a still from the camera (JPEG, about 640×480, around 40–60 KB) and POSTs it with the ticket to the Edge Function **`clock-photo`**.
3. The function checks the ticket (exists, unused, not expired), checks the file (JPEG, under 300 KB), saves it to the private bucket **`clock-photos`** at `<org_id>/<membership_id>/<event_id>.jpg`, and marks the ticket used and the event's photo as present.
4. If the upload never arrives, the event keeps `photo = missing`; the tablet also sends a "no photo" reason when it knows one (no camera, refused, error).
- Photo record per clock event: event id, organisation, membership, kind (in / break start / break end / out), taken at, storage path or the no-photo reason.

### Who sees photos

- **Timesheets**: each line shows small thumbnails for its events (in, breaks, out) or a "No photo" chip; tapping opens them larger. Signed URLs only, short-lived, created with the viewer's own session.
- **Storage policies**: read for the person themselves, and for time managers covering that person's property (set-based `private.rls_*` helpers, per SECURITY §1u). No anon access; no insert/update/delete for signed-in users — only the Edge Function writes and deletes.
- **"No photo" chips** also show on the Action Centre's timesheet items, so a manager notices before approving.

### Deletion after 60 days

- A daily scheduled job (pg_cron + pg_net, as `pms-sync` does) calls `clock-photo` in a delete mode, which removes files older than 60 days through the Storage API and clears their paths. The clock events and their "photo was taken" fact stay with the timesheet.
- When a person is deleted, their photos go with the existing deletion process.

### Privacy and compliance

- New personal data: photos of staff at work. Purpose: confirm who clocked in (preventing "buddy punching"). Lawful basis to be recorded in the staff privacy notice draft (legitimate interests, with the balancing reasons); staff are told at onboarding and on the tablet ("A photo is taken each time you clock").
- New COMPLIANCE_CHECKLIST section: purpose, notice, retention 60 days, access limits, no biometrics, DPIA screening (likely needed because it is systematic monitoring of employees), evidence with [V]/[S]/[A]. I will check the ICO's current employment-monitoring guidance before ticking anything.
- Storage estimate (not measured): about 50 KB per photo, 4 per shift. 30 staff × 30 days ≈ 180 MB a month; 60 days ≈ 350 MB per business of that size. The free plan's file-storage limit must be checked before launch with several businesses; LAUNCH_REMINDERS gets an entry.

### Security summary

- Tablet stays anon with its secret link; every tablet function checks the link and the module.
- PIN: keyed hash + Vault; per-tablet lockout; returned only to its owner (Clock in page) or to a time manager for that person's property (each reveal audited).
- Photo ticket: one use, 2 minutes, hashed, bound to one event; the Edge Function holds the only write key (Supabase secret).
- Bucket private; paths prefixed with org id; signed URLs only (project rule).
- SQL suite (new): cross-business isolation, only the person and time managers for their property can reveal a PIN (and each reveal is audited), anon gets nothing beyond the tablet functions, staff cannot read others' photos, manager outside the property cannot, PIN uniqueness, weak PINs never issued, per-tablet lockout, ticket single-use and expiry.

## Decided by the owner

- No names until a PIN is typed; big centred number pad (09/12/2026).
- Purpose: stop staff clocking in for each other (09/12/2026).
- 4-digit PIN, created by the system, unique, given at onboarding (09/12/2026).
- Managers can see a person's PIN when they forget it (09/12/2026).
- No photo → still clock in, marked "No photo" for the manager (09/12/2026).
- Photos go through a Supabase Edge Function into private storage (approach A, 09/12/2026).

## My calls (owner can change)

- 60-day photo retention; per-tablet 5-try / 2-minute lockout; person can view their own PIN any time; managers can issue a new PIN; existing PINs replaced.
- Camera preview on screen 2 so people see themselves.
- Live photo is a still from the camera stream, not a video.

## Left to the builder

- Exact table and function names, ticket format, image compression settings, component structure, message wording within the design system.

## Needs owner permission at build time

- Applying the migrations to the live database.
- Deploying the `clock-photo` Edge Function and setting its schedule.
- Replacing everyone's current PIN on live (staff will need their new PIN).
