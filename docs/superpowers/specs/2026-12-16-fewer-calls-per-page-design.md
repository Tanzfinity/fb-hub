# Fewer database calls per page: design (16/12/2026)

## Why
The live database is the free Nano size. On 16/12/2026 it stalled during busy bursts (e2e runs,
demo rebuild): even one-row reads hit the 8-second statement limit and a scheduled job could not
start. The functions themselves are fast once warm (action_centre 15 ms, workspace_context 13 ms,
approvals_count 2 ms), so the fix is fewer calls per page, not faster queries. Owner chose
approach C (16/12/2026).

## What each workspace page does today
Before its own data, every page under `/app/[orgSlug]` makes about five calls:
1. `workspace_context` (shared within the page by `cache()`).
2. `locations` (property picker, `listMyProperties`).
3. `legal_acceptances` (acceptable use policy check, `hasAcceptedAcceptableUse`).
4. `approvals_count` (managers; streamed, not awaited).
5. `reg_badge_count` (Regulatory button; streamed, not awaited).

After the page shows, the area tabs fetch `/app/[orgSlug]/tab-counts` (at most once a minute per
area, cached in the browser), which calls `workspace_context`, `action_centre` and a leave
request count.

## Goals
- Every page: one shell call (`workspace_context`) instead of five.
- The two badges come with the once-a-minute counts request instead of on every page.
- No behaviour change apart from badges that can be up to a minute old.

## Non-goals
- The dashboard's own calls (Action Centre, checklists, health): a later step.
- Any server-side caching across requests or people (`cacheComponents` stays off).

## Anti-goals
- The acceptable use policy check must not move to a cookie or anything the browser controls.
- A badge must never show a wrong 0: a failed read still means no badge.

## Approaches considered
- A. Fold all four reads into `workspace_context`. Fewest calls, but the slowest one
  (`approvals_count`) would hold up every manager's page.
- B. App only: badges move to the counts request; policy acceptance remembered in a cookie.
  No migration, but a legal check would trust the browser.
- C (chosen). Fold the two small, always-needed reads (locations, policy acceptance) into
  `workspace_context`; move both badges into the once-a-minute counts request.

## Design
### Database (one migration, needs owner approval before live)
`workspace_context(p_slug)` keeps its signature, stays `SECURITY INVOKER` under the caller's RLS,
and gains two keys (body otherwise copied from `20261210600200_workspace_level_rule.sql`):
- `locations`: the organisation's non-archived locations the caller can read (RLS), as
  `{id, name, created_at}` ordered by name, id. The app still filters to assigned ones unless
  `locations.access_all`, exactly as today.
- `aup_versions`: the acceptable-use-policy versions the caller has accepted (their own
  `legal_acceptances` rows, RLS). The app compares with `LEGAL_VERSION`, so a new policy version
  needs no migration.

SQL suite `workspace_context_test.sql` gains tests: locations match what the caller could read
directly (a team member assigned to one site still gets the list RLS gives them; no other
organisation's sites), `aup_versions` holds only the caller's own acceptances, and a
non-member still gets null.

### App
- `Workspace` gains `locations` and `acceptedAupVersions`. `listMyProperties` and
  `hasAcceptedAcceptableUse` read them instead of querying. `/account/terms` has no workspace,
  so it keeps its own query (one page, rarely visited).
- Rollout safety: if the live function has not been updated yet (keys missing), both fall back to
  their current query, so the app can deploy before the migration.
- The shell no longer starts `countApprovals` or `regulatoryBadgeCount`. The counts GET (renamed
  in code only if needed; the address `/tab-counts` stays) also returns `approvals` and
  `regulatory` when asked and allowed (same checks as today: `canApprove`, `showsRegulatory`),
  each null on failure.
- In the browser, one small store keeps the badges per business for 60 seconds and the tab
  counts per area for 60 seconds (as today); one request fetches whatever is stale. Both badges
  and tabs read from it. After the person approves or rejects something, the approvals badge
  is refreshed straight away (cache cleared), so their own actions never look stale.

### Tests
- SQL: the new suite tests above (failing first), plus `catalogue_test.sql` and
  `table_grants_test.sql`.
- Vitest: properties and legal read the workspace fields (and fall back when missing); the
  counts route returns badges only when allowed; the browser store fetches at most once a minute
  and clears the approvals badge after an approval.
- Before/after: count database calls for one page load locally (expected: about 5 → 1 for the
  page; badges and counts at most once a minute).

## Left to the builder
File names for the store and its hook; exact JSON shape of the counts response; whether the
approvals refresh hooks into the existing approval actions or the Approvals page.
