# Staff email addresses: who may read them

Status (23/12/2026): release 1 built and tested on a side branch, not live. Release 2 is only proposed here; it is not a
migration yet. Found during the department home work (task 10).

## The problem

Anyone in a business can read every colleague's sign-in email address. The screens show it in only a few places, but
`public.profiles` gives `authenticated` SELECT on the `email` column, and its policy covers every colleague, so a direct
call returns the whole list. For many people that is a private address.

Names and photos must stay readable: rotas, checklists, handovers and messages use them.

## Why it is not closed on the department home branch

The app in use names `email` in its queries. If the column's grant were removed first (migrations go before the app), those
queries would fail for everyone, not only for managers: names would vanish from checklists, the rota day, Food Safety, the
spa, and the sign-in profile itself. So it takes two releases.

Places that read it today:

| Where | Why |
| --- | --- |
| `src/core/people.ts` (used by almost every module) | Name fallback |
| `src/modules/food-safety/data.ts`, `src/modules/spa/data.ts`, `src/modules/spa/dept-day.ts`, `src/modules/rota/dept-day.ts` | Name fallback |
| `checklists/history/page.tsx`, `checklists/runs/[runId]/page.tsx` | Name fallback |
| `settings/people/page.tsx`, `settings/people/[membershipId]/page.tsx` | Shows the address to people managers |
| `src/app/app/[orgSlug]/settings/actions.ts` (invite, staff import) | Checks whether an address is already a member |
| `src/core/auth.ts` | The person's own address |
| Invoker functions: `sop_acknowledgement_status`, and to be checked `private.action_items_for`, `private.action_centre_for` | Name fallback; these stop working when the grant goes |
| Definer functions: `absence_report`, `action_assignees`, `allergen_approve`, `attendance_summary`, `hk_assignees`, `leave_request_history_export`, `ns_my_plan`, `overtime_summary`, `pay_rate_changes`, `set_sick_return`, `team_leavers` | Return the address as the name when a person has no name, so they leak it even without the grant |

## The rule (owner, 23/12/2026; replaces the 22/12/2026 proposal)

Within one business:

- Yourself: always.
- Any active member with more access than ordinary staff: every colleague's address, not only those they manage. That is
  supervisors, head chefs, department, duty and general managers, HR, the owner, and custom roles like them.
- Ordinary staff: nobody's but their own. Another business: never.
- An address is never used as a name. A person with no name shows as "Unnamed colleague" to everyone.

"More access than ordinary staff" is `private.can_see_staff_emails(p_org)`: the role holds any key in
`private.workspace_management_permissions()` (which includes `staff.manage`) or
`private.workspace_supervisor_permissions()`. Of the ten default roles only Team member has none. A custom role with, say,
only `staff.view` or `spa.manage` on top of a team member's keys does not pass.

## Steps

### Release 1: nothing reads the column any more (built)

1. [x] `supabase/tests/staff_emails_test.sql`, written first.
2. [x] `20261224010000_staff_emails_functions.sql`: `staff_emails(p_org, p_memberships)`, `my_email()` and
   `staff_email_taken(p_org, p_emails)` (needs `people.manage`, answers only for that business).
3. [x] `20261224010010_names_never_addresses.sql`: 21 functions say "Unnamed colleague" instead of the address, through
   `private.person_name()`. Beyond the table above this covers `delete_member`, `ns_attention`, `clock_do` (the clock-in
   tablet) and the notifications for leave, availability, shift swaps and late starts.
4. [x] App: names never fall back to an address, addresses come from `staffEmails()`, and
   `src/core/staff-email-reads.test.ts` fails if a query selects `email` or `*` from `profiles`.
5. [ ] Release and leave it running until no old tab or installed app is likely to be open (suggested: a week).

Rollback: `docs/rollback/2026-12-23-staff-emails.sql`.

### Release 2: close it (proposed SQL, not a migration yet)

6. [x] Written 29/12/2026 as `20270115100010` (not live yet; needs your go-ahead):

   ```sql
   -- A column cannot be taken out of a whole-table grant, so take the table's away and give the rest back.
   revoke select on public.profiles from authenticated;
   grant select (id, full_name, preferred_name, preferred_locale, avatar_path, created_at, updated_at)
     on public.profiles to authenticated;
   ```

   `table_grants_test.sql` then records the new state. A column added to `profiles` later needs its own grant.
7. [x] Rollback file `docs/rollback/2026-12-29-staff-emails-release-2.sql`: `grant select (email) on public.profiles to authenticated;`.

Tried on a local copy on 23/12/2026: the suites and the main pages for each kind of role work with this SQL applied.
`staff_emails_test.sql` (E7) applies the same SQL inside its own rolled-back transaction, so CI keeps proving it.

## Risks

- `select("*")` on `profiles` fails after step 6; step 4's check covers it.
- People without a name are harder to tell apart. Supervisors and managers can open the person's page for the address.
- Exports that used the address as the name (absence, overtime, attendance) change for unnamed people.
- Text already stored keeps any address it holds: old notifications, `allergen_dish_versions.approved_by_name` and
  `deleted_members.deleted_by_name`. Approved records are never rewritten.

## Owner decisions

1. Who sees colleagues' addresses? Everyone with more access than ordinary staff (23/12/2026).
2. Should the business owner see every address? Yes; covered by the same rule.
