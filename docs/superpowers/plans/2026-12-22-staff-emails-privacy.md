# Staff email addresses: who may read them

Status: proposed, not started (22/12/2026). Found during the department home work (task 10). Needs owner approval.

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

## The rule

- Yourself: always.
- Colleagues: people with `staff.manage`, for the people they manage (`private.can_manage_member()`), and nobody else.
- A person with no name shows as "Unnamed colleague", never as an address.

## Steps

### Release 1: nothing reads the column any more

1. Failing test first: `supabase/tests/staff_emails_test.sql` with the default roles (waiter, supervisor, department manager,
   general manager, owner, another business), for the table, the new functions and each name-returning function.
2. Migration: `public.staff_emails(p_org uuid, p_memberships uuid[])`, returning addresses only for the caller and the people
   they manage; `public.my_email()`; `public.staff_email_taken(p_org uuid, p_emails text[])`, needing the invite permission and
   answering only for that business. Definer, `search_path = ''`, nothing to `anon`.
3. Migration: the functions above fall back to a neutral label instead of the address.
4. App: every row in the table above moves to those functions or drops the address. `displayName()` gets the neutral fallback
   from the messages file. A Vitest check fails if any query selects `email` from `profiles`.
5. Release and leave it running until no old tab or installed app is likely to be open (suggested: a week).

### Release 2: close it

6. Migration: revoke SELECT on `profiles` from `authenticated`, then grant it back on every column except `email`.
   `table_grants_test.sql` records the new state.
7. Rollback file: `grant select (email) on public.profiles to authenticated;`.

## Risks

- `select("*")` on `profiles` fails after step 6; step 4's check must cover it.
- People without a name become harder to tell apart. Settings > People still shows the address to managers.
- Exports that use the address as the name (absence, overtime, attendance) change for unnamed people.

## Owner decisions

1. Should supervisors see their team's addresses? Suggested: no.
2. Should the business owner see every address? Suggested: yes; they manage everyone.
