# Keeping every business's data safe: plan

> **For agentic workers:** use superpowers:executing-plans, task by task, tests first. Status: **approved by the owner on 01/01/2027; stage 1 started.** Nothing bought or switched on. The choice between A and B (section 4) is still open.

**Goal:** no business loses its data, whatever fails: a person's mistake, a fault in our code, an attack, or a supplier. Records and documents stay available for as long as the business uses Taventra Hub, and it can take them all with it.

Evidence: [V] read on the official page or checked in our own database on 01/01/2027, [S] seen in search results only, [A] our own judgement. No system can promise that loss is impossible. This plan makes sure that no single failure or stolen password can destroy every copy, and proves it by practising.

## 1. Where we stand today

| Fact | Evidence |
|---|---|
| The live database has **no automatic backup** on the free plan. | [V] supabase.com/pricing |
| It holds one demo and the owner's own workspace: 234 MB of a 500 MB limit, and 40 small files. No real business yet. | [V] live database |
| Supabase's database backups **never include uploaded files**, on any plan. Restoring an old backup does not bring back a deleted file. | [V] Supabase backups page |
| If the Supabase project is deleted, **its backups are deleted too**. | [V] same page |
| National Insurance numbers, spa health answers, clock-in PINs and the hotel system password are encrypted. Their four keys are in Supabase's Vault, and an ordinary export leaves them out. **Without the keys a copy of those details can't be read.** | [V] our database; Supabase guides |
| Nothing in the live database stops a whole real business being deleted by a fault in server code or a database change (stage 1 fixes it). People using the app can't do it. | [V] triggers and permissions |
| The contract promises a 30-day export when a business leaves. There is no "download everything" yet. | [V] draft DPA, section 10 |
| The code and the database's structure are on GitHub and match live. | [V] compared 01/01/2027 |

## 2. The solution: three layers

1. **Live**, in London, on Supabase's paid plan.
2. **Supabase's own backups**, in London, for going back quickly.
3. **Our own locked copy at another company, in another country.** Every night: the database, every new file, the encryption keys and the code. Encrypted before it leaves, and locked so that **nobody can change or delete it before its date, us included**. This layer is what protects against a closed Supabase account, a stolen password or ransomware.

The third layer goes to **Scaleway Object Storage**, in Paris or Amsterdam. It is already the choice for emails, so it adds no extra supplier. Its "compliance" lock stops every user, administrators included, from deleting or shortening [S]. One exception: closing the whole Scaleway account removes the copies [S]. So that account gets its own email address, two-step sign-in and no shared password with Supabase.

Considered and not chosen: **Amazon in London** keeps everything in the UK, but Supabase itself runs there, so one failure could hit both. **Supabase backups alone** miss files and disappear with the project. **Our own server** needs somebody to look after it.

### What happens when something goes wrong

| What happens | What is lost at most | How it comes back |
|---|---|---|
| Somebody deletes or overwrites records | Nothing that existed at the last copy; see the choice in section 4 | The business's records are taken from a copy and put back, without touching other businesses |
| A file is deleted by mistake | Nothing, if it was copied the night before | From the locked copy |
| A fault in our code damages many records | 2 minutes (choice A) or 6 hours (choice B) | Back to just before the fault |
| Supabase's London service or our account is gone | Up to 6 hours | New project from the locked copy |
| A password is stolen or ransomware strikes | Up to 6 hours | The locked copy can't be changed |
| Scaleway is gone | Nothing | Layers 1 and 2 still stand; start a new copy |

Time to be running again: the aim is **4 hours**, to be measured in the practice and corrected if it is not true [A].

## 3. How long things are kept

**Backups are not the archive.** A business's records stay in the live app for as long as it is a customer. UK companies must keep accounting records for 6 years after the financial year, and payroll records for 3 years after the tax year [V] gov.uk.

| What | Kept |
|---|---|
| Records and documents in the app | While the business uses Taventra Hub, unless it deletes them or a time it has chosen ends |
| Locked copies of the database | Every 6 hours for 7 days, nightly for 35 days, monthly for 11 months |
| Locked copies of files | While the file is in the app. After deletion: 90 days for people's private files (HR, staff, applicants, clock-in photos), 11 months for the rest |
| A business that leaves | Full download for 30 days, then deleted from the app. The last copies expire within 12 months, as the contract says |

Keeping backups for ever would break data protection law and our own contract, which says 12 months at most. If records deleted on purpose come back with a restore, they are deleted again before anybody can use the app (task 5).

## 4. Costs and the one real choice

| | A: recommended | B: cheaper |
|---|---|---|
| Supabase Pro | US$25 a month [V] | US$25 a month [V] |
| Going back to any moment of the last 7 days | US$100 a month [V] | Not included; daily backups for 7 days |
| Locked copy at Scaleway | About €3 a month for 200 GB [S: €0.015–0.016 per GB] | The same |
| **Total a month** | **About US$125 and €3** | **About US$25 and €3** |
| **Most that could be lost** | **About 2 minutes** | **Up to 6 hours** |

Before tax and currency changes; check every price again on the day. Running the nightly job is expected to cost little or nothing, to be confirmed. Practising a restore needs a second Supabase project for a few hours. The approved budget is £100 in total, so either choice needs its own approval in BUDGET.md. Vercel Pro for commercial hosting is separate.

**Why A:** six hours can hold a whole dinner service: clock-ins, temperatures, allergen checks, takings. Those can't be typed in again truthfully afterwards. Start paying the day before the first real business enters data, not earlier.

Growth [A]: 100 hotels with 10 GB each would be about 1 TB: roughly €16 a month at Scaleway, and US$19 for files above Supabase's included 100 GB.

## 5. Building it

Stages 1 to 3 must be finished, and the practice passed, **before any real business enters data**. Stage 1 costs nothing and can start now. Every commit is pushed at once.

### Stage 1: no accidental deletion (free)

- **Task 1. A real business can't be deleted by accident.** *Built 01/01/2027, not live.*
  Migration `20270205100010_business_stays`, suite `business_stays_test.sql`: a real business, its properties, departments and people can't be deleted, not even by the service role or the table's owner, and the four tables can't be emptied. Ended demos still go; a demo that was bought is a real business; a real business can't be turned into a demo. A deleted person is still erased after 10 years.
  Simpler than first planned: there is no approved closing request yet. A business that leaves is closed by a change written for it, until stage 4 adds the proper steps.
- **Task 2. What the app deletes by itself.** *Built 01/01/2027, not live.*
  `docs/WHAT_IS_DELETED.md` lists every clean-up, `clean_ups_listed_test.sql` fails when one is missing, and the Help guide "How long records are kept" tells the customers. Fixed: hotel figures were deleted after 400 days, although Finance needs them; a hold on a person didn't keep their closed cases (`20270205100030`). Left for the owner: the records in section 2 of that document that go at a time the business can't change.

### Stage 2: the locked copy

- **Task 3. The backup job** (`ops/backup/`, Node 22, its own container, run on Scaleway's scheduler; outside the web app).
  Every 6 hours: `pg_dump` of schemas `public`, `private`, `auth`, `storage` and `supabase_migrations` over the direct or session connection, with a login that can only read. **Check before sending:** restore it into an empty PostgreSQL 17 inside the job and compare the number of rows in every table. Then encrypt with `age` to two public keys, upload with a lock, and write a manifest (time, size, SHA-256, rows a table, last migration).
  Every night: copy new files of all 15 buckets **after** the database copy, so that every file it names is there; renew the lock of files that still exist; a `git bundle` of every branch; the four field keys, encrypted in the same way.
  The job can add to the store but not delete or shorten. Tests: a changed byte, a missing table, a missing file, a full disk and a cut connection each end as "failed", never as a good copy.
  Prove first, on a test project: whether a read-only login can read `auth` and `storage`, and whether files can be read without a key that can also write. If not, say so and choose again.
- **Task 4. Somebody is told when a copy is missing.**
  Table `private.backup_runs` and the function `backup_report(...)`, which only the job's own login may call. Taventra Console gets "Backups": last good copy, size, files, last practice. Red and a notification to every platform admin when no good copy is younger than 8 hours, when a copy is less than half the size of the one before, or when many files vanish. The check must also work when the job never starts.

### Stage 3: getting it back

- **Task 5. Restore scripts and a written guide** (`docs/RESTORE.md`, plain steps).
  (a) The whole service into a new project: database, sign-ins, field keys, files, server functions, settings; scheduled jobs and outgoing messages stay **off** until checked. (b) One business: copy its rows into a side database, show what differs, put back only what was chosen, in one transaction. (c) One file. Everything deleted on purpose since the copy is deleted again, from a list of ids kept with the locked copy.
- **Task 6. Practise.**
  Restore the demo from nothing with only the locked copy and the recovery key. Check rows, files, sign-in, an encrypted NI number, and that one business never sees another. Write down the real time. Repeat every 3 months and after each big database change; the Console shows red when it is overdue.

### Stage 4: a business's own copy

- **Task 7. "Download everything".** For the owner of a business, with two-step sign-in: every record as spreadsheets and every document in folders, made in the background and kept 7 days. It respects HR and pay access and goes in the access log. Tests: nothing of another business; nothing missing compared with the tables.

### Words and law

- **Task 8.** DPA, sub-processor list, privacy notice: Scaleway and the EU copy, the keeping times, and "backups are hosted in London", which would no longer be the whole truth. SECURITY.md, COMPLIANCE_CHECKLIST 7.2, LAUNCH_REMINDERS, BUDGET. No page promises backups until the practice has passed. To the solicitor: copies in the EU, deletion in backups, the 11 months. The ICO and NCSC pages could not be opened from here; read them before task 8.

## 6. What only the owner can do

1. Choose A or B, and approve the cost when the first business is near.
2. Open the Scaleway account (for stage 2), with its own email address and two-step sign-in.
3. Keep the **recovery key**. Without it the locked copies can't be opened, by anybody. Two copies in two places: a password manager and a sealed paper copy elsewhere. Never in chat, email or GitHub.
4. Name a second trusted person who can open the sealed copy if you can't.

## 7. What a reviewer should try to break

1. A backup that "succeeded" but is empty, half done or from the wrong project.
2. Encrypted fields after a restore into a new project.
3. A stolen job login: what can it read, delete or overwrite?
4. Restoring one business while others work; the same restore run twice.
5. Somebody erased on request who comes back after a restore.

**Finished when:** the demo has been rebuilt from the locked copy and the recovery key alone; every check in task 6 has passed; a stopped job has turned the Console red; and the owner holds both copies of the key.

## Sources

- https://supabase.com/docs/guides/platform/backups [V]
- https://supabase.com/docs/guides/platform/manage-your-usage/point-in-time-recovery [V]
- https://supabase.com/pricing [V]
- https://supabase.com/docs/guides/platform/clone-project [V]
- https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore [V]
- https://supabase.com/docs/guides/database/vault [V]
- https://www.gov.uk/running-a-limited-company/company-and-accounting-records [V]
- https://www.gov.uk/paye-for-employers/keeping-records [V]
- https://www.scaleway.com/en/pricing/storage/ and https://www.scaleway.com/en/docs/object-storage/how-to/use-object-lock/ [S]
- https://www.ncsc.gov.uk/collection/ransomware-resistant-backups/principles-for-ransomware-resistant-cloud-backups [S]
