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
};

export const helpGuides: HelpGuide[] = [
  {
    slug: "find-your-way-around",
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
    section: "foodSafety",
    audience: "managers",
    device: "desktop",
    minutes: 3,
    steps: [{ key: "records", shot: "fs-records" }, { key: "keep" }],
    related: ["record-temperatures-cleaning-and-deliveries", "approve-allergen-information"],
  },
  {
    slug: "approve-allergen-information",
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
    section: "reports",
    audience: "managers",
    device: "desktop",
    minutes: 3,
    steps: [{ key: "hub" }, { key: "overview", shot: "reports-overview" }, { key: "sections" }],
    related: ["use-today-and-the-action-centre"],
  },
  {
    slug: "report-and-fix-a-fault",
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
    section: "modules",
    audience: "everyone",
    device: "desktop",
    minutes: 2,
    steps: [{ key: "ask", shot: "assistant-ask" }, { key: "answer" }],
    related: ["complete-a-checklist"],
  },
  {
    slug: "connect-rezlynx",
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
];

export function getGuide(slug: string): HelpGuide | undefined {
  return helpGuides.find((g) => g.slug === slug);
}

export function getShot(id: ShotId): Shot {
  return shots[id] as Shot;
}
