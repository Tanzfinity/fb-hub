// Public Help Centre (/help): which guides exist, their steps and the screenshot each
// step shows. All wording is in the messages file under "help". Screenshots and their
// marker positions come from `scripts/help-screenshots.mjs` (src/help/shots.json).
import shots from "./shots.json";

export type HelpSectionKey =
  | "gettingStarted"
  | "setup"
  | "everyday"
  | "rotaTime"
  | "people"
  | "foodSafety"
  | "reports"
  | "modules"
  | "staff";

export const helpSections: HelpSectionKey[] = [
  "gettingStarted",
  "setup",
  "everyday",
  "rotaTime",
  "people",
  "foodSafety",
  "reports",
  "modules",
  "staff",
];

export type HelpAudience = "everyone" | "managers" | "staff" | "owners";

export type ShotId = keyof typeof shots;

export type Shot = {
  src: string;
  width: number;
  height: number;
  device: "desktop" | "phone";
  markers: { n: number; x: number; y: number; w: number; h: number }[];
};

export type HelpGuide = {
  slug: string;
  section: HelpSectionKey;
  audience: HelpAudience;
  device: "desktop" | "phone";
  minutes: number;
  /** Step keys (messages: help.guides.<slug>.steps.<key>) and the screenshot each shows. */
  steps: { key: string; shot?: ShotId }[];
  related: string[];
  /**
   * Workspace pages this guide explains, as paths under `/app/<business>` ("" is Overview).
   * The "?" in a page header opens the guide whose route matches the page most closely.
   */
  routes?: string[];
};

export const helpGuides: HelpGuide[] = [
  {
    slug: "find-your-way-around",
    routes: [""],
    section: "gettingStarted",
    audience: "everyone",
    device: "desktop",
    minutes: 3,
    steps: [
      { key: "layout", shot: "nav-overview" },
      { key: "actionCentre", shot: "nav-action-centre" },
      { key: "account", shot: "nav-account" },
    ],
    related: [
      "complete-a-checklist",
      "build-and-publish-the-rota",
      "use-today-and-the-action-centre",
    ],
  },
  {
    slug: "complete-a-checklist",
    routes: ["checklists"],
    section: "everyday",
    audience: "staff",
    device: "phone",
    minutes: 3,
    steps: [
      { key: "open", shot: "checklist-list" },
      { key: "tick", shot: "checklist-tick" },
      { key: "temperature", shot: "checklist-temperature" },
      { key: "finish", shot: "checklist-complete" },
    ],
    related: ["find-your-way-around", "record-temperatures-cleaning-and-deliveries"],
  },
  {
    slug: "build-and-publish-the-rota",
    routes: [
      "rota",
      "rota/planning",
      "rota/week-plan",
      "rota/history",
      "rota/print",
      "rota/range",
      "rota/shifts",
      "rota/people",
      "rota/export",
    ],
    section: "rotaTime",
    audience: "managers",
    device: "desktop",
    minutes: 5,
    steps: [
      { key: "open", shot: "rota-open" },
      { key: "add", shot: "rota-add-shift" },
      { key: "unsaved", shot: "rota-unsaved" },
      { key: "save", shot: "rota-review" },
      { key: "publish", shot: "rota-publish" },
      { key: "confirm", shot: "rota-publish-confirm" },
    ],
    related: ["record-and-approve-leave", "clocking-and-timesheets"],
  },
  {
    slug: "turn-on-two-step-sign-in",
    section: "gettingStarted",
    audience: "everyone",
    device: "desktop",
    minutes: 3,
    steps: [{ key: "open", shot: "mfa-security" }, { key: "scan" }, { key: "signIn" }],
    related: ["find-your-way-around"],
  },
  {
    slug: "set-up-properties-and-modules",
    routes: ["settings/organisation", "settings/locations", "settings/modules"],
    section: "setup",
    audience: "owners",
    device: "desktop",
    minutes: 5,
    steps: [
      { key: "property", shot: "settings-properties" },
      { key: "departments", shot: "settings-departments" },
      { key: "modules", shot: "settings-modules" },
    ],
    related: ["invite-your-team", "find-your-way-around"],
  },
  {
    slug: "invite-your-team",
    routes: ["settings/people"],
    section: "setup",
    audience: "owners",
    device: "desktop",
    minutes: 4,
    steps: [
      { key: "invite", shot: "settings-invite" },
      { key: "send" },
      { key: "roles", shot: "settings-roles" },
    ],
    related: ["set-up-properties-and-modules", "turn-on-two-step-sign-in"],
  },
  {
    slug: "use-today-and-the-action-centre",
    routes: ["today", "actions"],
    section: "everyday",
    audience: "managers",
    device: "desktop",
    minutes: 4,
    steps: [
      { key: "today", shot: "today-overview" },
      { key: "actions", shot: "actions-panel" },
      { key: "deal" },
    ],
    related: ["find-your-way-around", "tasks-and-handovers"],
  },
  {
    slug: "tasks-and-handovers",
    routes: ["tasks", "handovers"],
    section: "everyday",
    audience: "managers",
    device: "desktop",
    minutes: 4,
    steps: [
      { key: "task", shot: "tasks-new" },
      { key: "handover", shot: "handover-new" },
      { key: "submit", shot: "handover-submit" },
    ],
    related: ["use-today-and-the-action-centre", "report-an-issue"],
  },
  {
    slug: "report-an-issue",
    routes: ["issues"],
    section: "everyday",
    audience: "staff",
    device: "phone",
    minutes: 2,
    steps: [
      { key: "what", shot: "issue-type" },
      { key: "details", shot: "issue-details" },
      { key: "send", shot: "issue-send" },
    ],
    related: ["report-and-fix-a-fault", "complete-a-checklist"],
  },
  {
    slug: "record-and-approve-leave",
    routes: ["requests", "approvals", "rota/leave", "rota/absence"],
    section: "rotaTime",
    audience: "managers",
    device: "desktop",
    minutes: 4,
    steps: [
      { key: "record", shot: "leave-record" },
      { key: "approve", shot: "leave-approvals" },
    ],
    related: ["build-and-publish-the-rota", "your-shifts-and-leave"],
  },
  {
    slug: "clocking-and-timesheets",
    routes: ["clock", "rota/timesheets"],
    section: "rotaTime",
    audience: "managers",
    device: "desktop",
    minutes: 5,
    steps: [
      { key: "setup", shot: "clocking-setup" },
      { key: "timesheets", shot: "timesheets-approve" },
    ],
    related: ["build-and-publish-the-rota", "record-and-approve-leave"],
  },
  {
    slug: "staff-profiles-and-onboarding",
    routes: ["staff"],
    section: "people",
    audience: "managers",
    device: "desktop",
    minutes: 4,
    steps: [
      { key: "team", shot: "staff-list" },
      { key: "profile", shot: "staff-profile" },
      { key: "steps", shot: "onboarding-steps" },
    ],
    related: ["invite-your-team"],
  },
  {
    slug: "record-temperatures-cleaning-and-deliveries",
    routes: [
      "food-safety",
      "food-safety/equipment",
      "food-safety/cleaning",
      "food-safety/deliveries",
    ],
    section: "foodSafety",
    audience: "everyone",
    device: "desktop",
    minutes: 4,
    steps: [
      { key: "temperatures", shot: "fs-temperatures" },
      { key: "cleaning", shot: "fs-cleaning" },
      { key: "deliveries", shot: "fs-deliveries" },
    ],
    related: ["get-records-ready-for-an-inspection", "complete-a-checklist"],
  },
  {
    slug: "get-records-ready-for-an-inspection",
    routes: ["food-safety/records"],
    section: "foodSafety",
    audience: "managers",
    device: "desktop",
    minutes: 3,
    steps: [{ key: "records", shot: "fs-records" }, { key: "keep" }],
    related: ["record-temperatures-cleaning-and-deliveries", "approve-allergen-information"],
  },
  {
    slug: "approve-allergen-information",
    routes: ["allergens"],
    section: "foodSafety",
    audience: "managers",
    device: "desktop",
    minutes: 5,
    steps: [
      { key: "dishes", shot: "allergen-dishes" },
      { key: "recipe", shot: "allergen-dish-recipe" },
      { key: "approve", shot: "allergen-dish-approve" },
      { key: "chart", shot: "allergen-chart" },
    ],
    related: ["get-records-ready-for-an-inspection"],
  },
  {
    slug: "read-your-reports",
    routes: ["reports"],
    section: "reports",
    audience: "managers",
    device: "desktop",
    minutes: 3,
    steps: [
      { key: "hub" },
      { key: "performance" },
      { key: "overview", shot: "reports-overview" },
      { key: "sections" },
    ],
    related: ["use-today-and-the-action-centre"],
  },
  {
    slug: "report-and-fix-a-fault",
    routes: ["maintenance"],
    section: "modules",
    audience: "everyone",
    device: "desktop",
    minutes: 3,
    steps: [
      { key: "report", shot: "maint-new" },
      { key: "fix", shot: "maint-job" },
    ],
    related: ["report-an-issue"],
  },
  {
    slug: "run-an-audit",
    routes: ["audits"],
    section: "modules",
    audience: "managers",
    device: "desktop",
    minutes: 4,
    steps: [
      { key: "start", shot: "audit-start" },
      { key: "answer" },
      { key: "result", shot: "audit-result" },
    ],
    related: ["get-records-ready-for-an-inspection"],
  },
  {
    slug: "count-your-stock",
    routes: ["stock"],
    section: "modules",
    audience: "managers",
    device: "desktop",
    minutes: 4,
    steps: [
      { key: "items", shot: "stock-items" },
      { key: "count", shot: "stocktake-start" },
      { key: "signOff" },
    ],
    related: ["read-your-reports"],
  },
  {
    slug: "plan-an-event",
    routes: ["events"],
    section: "modules",
    audience: "managers",
    device: "desktop",
    minutes: 5,
    steps: [
      { key: "list", shot: "events-list" },
      { key: "numbers", shot: "event-detail" },
      { key: "sheet", shot: "event-sheet" },
      { key: "fields" },
      { key: "templates" },
      { key: "writers" },
      { key: "readers" },
      { key: "share" },
      { key: "menu" },
    ],
    related: ["build-and-publish-the-rota"],
  },
  {
    slug: "ask-the-assistant",
    routes: ["assistant"],
    section: "modules",
    audience: "everyone",
    device: "desktop",
    minutes: 2,
    steps: [{ key: "ask", shot: "assistant-ask" }, { key: "answer" }],
    related: ["complete-a-checklist"],
  },
  {
    slug: "connect-rezlynx",
    routes: ["settings/integrations"],
    section: "modules",
    audience: "owners",
    device: "desktop",
    minutes: 4,
    steps: [
      { key: "open" },
      { key: "practice" },
      { key: "details" },
      { key: "rooms" },
      { key: "sync" },
      { key: "where" },
      { key: "problems" },
    ],
    related: [
      "turn-on-two-step-sign-in",
      "build-and-publish-the-rota",
      "use-today-and-the-action-centre",
    ],
  },
  {
    slug: "your-shifts-and-leave",
    routes: ["rota/me"],
    section: "staff",
    audience: "staff",
    device: "phone",
    minutes: 3,
    steps: [
      { key: "shifts", shot: "my-shifts" },
      { key: "leave", shot: "my-leave" },
      { key: "availability" },
      { key: "reminders" },
    ],
    related: ["complete-a-checklist", "report-an-issue"],
  },
  {
    slug: "prep-86-and-refusals",
    routes: ["eighty-six"],
    section: "everyday",
    audience: "everyone",
    device: "phone",
    minutes: 3,
    steps: [
      { key: "prep" },
      { key: "manage" },
      { key: "eightySix" },
      { key: "refusal" },
      { key: "review" },
    ],
    related: ["complete-a-checklist", "use-today-and-the-action-centre"],
  },
  {
    slug: "regulatory-intelligence",
    routes: ["regulatory"],
    section: "modules",
    audience: "managers",
    device: "desktop",
    minutes: 4,
    steps: [
      { key: "open" },
      { key: "library" },
      { key: "updates" },
      { key: "assess" },
      { key: "licences" },
      { key: "reminders" },
    ],
    related: ["use-today-and-the-action-centre"],
  },
  {
    slug: "prepare-for-martyns-law",
    routes: ["regulatory/martyns-law"],
    section: "modules",
    audience: "managers",
    device: "desktop",
    minutes: 3,
    steps: [{ key: "capacity" }, { key: "procedures" }, { key: "drills" }, { key: "sia" }],
    related: ["regulatory-intelligence"],
  },
  {
    slug: "cost-a-dish",
    routes: ["stock/costing"],
    section: "modules",
    audience: "managers",
    device: "desktop",
    minutes: 3,
    steps: [{ key: "lines" }, { key: "price" }, { key: "sites" }, { key: "review" }],
    related: ["count-your-stock", "approve-allergen-information"],
  },
  {
    slug: "take-spa-bookings-on-your-website",
    routes: ["spa/setup/online"],
    section: "modules",
    audience: "managers",
    device: "desktop",
    minutes: 6,
    steps: [
      { key: "ready" },
      { key: "switchOn" },
      { key: "website" },
      { key: "add" },
      { key: "builders" },
      { key: "requests" },
      { key: "guest" },
      { key: "off" },
    ],
    related: [
      "take-payments-for-online-spa-bookings",
      "spa-treatments-and-bookings",
      "build-and-publish-the-rota",
    ],
  },
  {
    slug: "take-payments-for-online-spa-bookings",
    routes: [],
    section: "modules",
    audience: "managers",
    device: "desktop",
    minutes: 5,
    steps: [
      { key: "connect" },
      { key: "choose" },
      { key: "guest" },
      { key: "answer" },
      { key: "fee" },
      { key: "refund" },
      { key: "problems" },
    ],
    related: ["take-spa-bookings-on-your-website", "spa-treatments-and-bookings"],
  },
  {
    slug: "spa-treatments-and-bookings",
    routes: ["spa", "spa/diary", "spa/bookings", "spa/waitlist", "spa/vouchers", "spa/packages"],
    section: "modules",
    audience: "managers",
    device: "desktop",
    minutes: 7,
    steps: [
      { key: "setup" },
      { key: "hours" },
      { key: "prices" },
      { key: "booking" },
      { key: "book" },
      { key: "colours" },
      { key: "move" },
      { key: "block" },
      { key: "several" },
      { key: "vouchers" },
      { key: "waitlist" },
      { key: "myDay" },
      { key: "consult" },
      { key: "guestData" },
    ],
    related: ["build-and-publish-the-rota", "read-your-reports"],
  },
  {
    slug: "housekeeping-and-lost-property",
    routes: ["housekeeping"],
    section: "modules",
    audience: "everyone",
    device: "phone",
    minutes: 4,
    steps: [
      { key: "setup" },
      { key: "assign" },
      { key: "clean" },
      { key: "inspect" },
      { key: "lost" },
    ],
    related: ["report-and-fix-a-fault", "complete-a-checklist"],
  },
  {
    slug: "haccp-and-suppliers",
    routes: ["food-safety/haccp", "food-safety/suppliers"],
    section: "foodSafety",
    audience: "managers",
    device: "desktop",
    minutes: 4,
    steps: [{ key: "plan" }, { key: "review" }, { key: "suppliers" }, { key: "approve" }],
    related: ["record-temperatures-cleaning-and-deliveries", "get-records-ready-for-an-inspection"],
  },
  {
    slug: "use-the-clock-in-tablet",
    routes: ["rota/clocking"],
    section: "rotaTime",
    audience: "managers",
    device: "desktop",
    minutes: 3,
    steps: [{ key: "method" }, { key: "link" }, { key: "pins" }, { key: "clockIn" }],
    related: ["clocking-and-timesheets", "your-shifts-and-leave"],
  },
  {
    slug: "restaurant-kitchen-and-bar",
    routes: ["restaurant", "kitchen", "bar"],
    section: "everyday",
    audience: "everyone",
    device: "desktop",
    minutes: 2,
    steps: [{ key: "pages" }, { key: "kitchen" }, { key: "bar" }],
    related: ["prep-86-and-refusals", "record-temperatures-cleaning-and-deliveries"],
  },
  {
    slug: "your-department-dashboard",
    routes: ["departments"],
    section: "gettingStarted",
    audience: "managers",
    device: "desktop",
    minutes: 3,
    steps: [
      { key: "home" },
      { key: "cards" },
      { key: "needs" },
      { key: "switch" },
      { key: "limits" },
    ],
    related: ["find-your-way-around", "personalise-your-workspace"],
  },
  {
    slug: "personalise-your-workspace",
    section: "gettingStarted",
    audience: "everyone",
    device: "desktop",
    minutes: 2,
    steps: [{ key: "pins" }, { key: "dashboard" }, { key: "notifications" }],
    related: ["find-your-way-around", "my-work-and-search"],
  },
  {
    slug: "my-work-and-search",
    routes: ["inbox", "search", "notifications"],
    section: "gettingStarted",
    audience: "everyone",
    device: "desktop",
    minutes: 2,
    steps: [{ key: "needs" }, { key: "waiting" }, { key: "updates" }, { key: "search" }],
    related: ["find-your-way-around", "use-today-and-the-action-centre"],
  },
];

/**
 * The guide for a workspace page (Phase A5): the longest route that is the page's path or a
 * whole-segment prefix of it. Overview ("") only matches the Overview itself.
 */
export function guideForPath(pathname: string): HelpGuide | undefined {
  const m = /^\/app\/[^/]+(?:\/(.*))?$/.exec(pathname);
  if (!m) return undefined;
  const rest = (m[1] ?? "").replace(/\/+$/, "");
  let best: { guide: HelpGuide; length: number } | undefined;
  for (const guide of helpGuides) {
    for (const route of guide.routes ?? []) {
      const hit = route === "" ? rest === "" : rest === route || rest.startsWith(`${route}/`);
      if (hit && (!best || route.length > best.length)) best = { guide, length: route.length };
    }
  }
  return best?.guide;
}

export function getGuide(slug: string): HelpGuide | undefined {
  return helpGuides.find((g) => g.slug === slug);
}

export function getShot(id: ShotId): Shot {
  return shots[id] as Shot;
}
