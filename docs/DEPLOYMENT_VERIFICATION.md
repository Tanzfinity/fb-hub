# Deployment verification and open issues

_Kept at the owner's request on 05/12/2026: "Keep this report and we will fix the outstanding issues." Read-only checks: nothing was deployed and no settings, code, database or data were changed during the verification._

## Verification of commit `94b72f7` (05/12/2026)

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | GitHub Actions | Passed | CI run on push, 11:21:13 → 11:24:34 UTC. Install, format, lint, typecheck, tests and build all green. |
| 2 | Vercel picked up the commit | Yes | The commit's status reads "Vercel: success". Deployment `dpl_8GMgr3FngvYsX2TgseUxXpW5Bdwj` came from Git, branch `claude/fb-hub-product-spec-21oa66`. |
| 3 | Deployment finished | READY | Building 11:21:14, ready 11:21:50 UTC; build itself 24 s; 57 pages generated; no alias error. |
| 4 | Node.js version | 22.x | Build log: "Due to engines node 22.x in your package.json … Node.js Version 22.x will be used instead". |
| 5 | Build errors | None | Compile, TypeScript, page generation and "Deployment completed". |
| 5 | Runtime errors since this deployment | None | Vercel reports no runtime errors since 11:21 UTC. |
| 6 | Preview or Production | Production | Serves `fb-hub-eight.vercel.app` and the project's other addresses; functions in London (`lhr1`). Every push to the feature branch deploys to production. |

## Open issues to fix later

| # | Issue | Who | Notes |
|---|---|---|---|
| 1 | Action Centre page throws if the text for an item type is missing | Claude (code, needs approval) | 54 `MISSING_MESSAGE: actionCentre.kinds.*` errors up to 05/12 00:39 UTC, all from `dpl_2TCrj…`, a redeploy on 02/12 of old commit `f25e2bf` that predates those texts (probably an old open tab). The current file has all the texts. Harden `src/components/action-centre/action-list.tsx` to show a fallback label instead of failing. |
| 2 | Database timeouts (`57014`) in `action_centre` and `approvals_count` | Watch | 7 events, last 04/12 20:09 UTC, before the later speed work, on older deployments. Re-check once real traffic arrives. |
| 3 | Vercel Node.js setting says 26.x | Owner | No effect, because `engines` wins, but every build logs a warning. Vercel → Settings → Node.js version → 22.x. |
| 4 | Builds run in Washington (`iad1`) | Owner (decision) | The app runs in London (`lhr1`); only the code is compiled in the US. Note this for data-residency questions. Changing the build location is a setting and may need a paid plan. |
| 5 | pnpm skipped build scripts for `@parcel/watcher` and `@swc/core` | Info | The build succeeds. Review with `pnpm approve-builds` if it ever matters. |
| 6 | Live `Permissions-Policy` header not confirmed on production | Owner | This session cannot reach `*.vercel.app`. Confirmed on the local server only. Check in the browser: dev tools → Network → Response headers. |
| 7 | Leaked-password protection is off | Owner (paid) or Claude (free code option) | Supabase offers it on the Pro plan and above only [V: supabase.com/docs/guides/auth/password-security]. This project's organisation is on the Free plan. See LAUNCH_REMINDERS §1. |
| 8 | Second `glob` advisory path (`exceljs>unzipper>fstream>rimraf>glob`) | Watch | Cannot be overridden safely (rimraf 2 uses glob's old callback API) and no user input reaches it. Goes away when `exceljs` updates. |
| 9 | Supabase advisor notes: `pg_net` in `public`, definer functions, 19 foreign keys without an index, 113 unused indexes | Later | Database changes need owner approval. |
| 10 | E2E test accounts and a GitHub token are not set in the session | Owner (optional) | Needed only to run the end-to-end tests here and to use the GitHub plugin's tools. |
| 11 | Vercel Hobby does not allow commercial use; branch protection needs a paid GitHub plan | Owner (at launch) | In BUDGET.md and LAUNCH_REMINDERS. |
| 12 | Public demo (`/demo`) broken: "Allow anonymous sign-ins" was off on the London project (seen 05/12/2026; most likely never switched on after the move on 02/12) | Owner (dashboard) | **Fixed 05/12/2026:** the owner switched anonymous sign-ins on; a browser test opened a demo workspace in about 5 s with no console errors. Database side checked read-only: `start_demo()` and the demo seed functions exist, and `start_demo()` clears expired demos and anonymous users older than 25 hours. Do not turn on CAPTCHA in Supabase until the app sends a CAPTCHA token, or every sign-in will fail. |
