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
  | "staff";

export const helpSections: HelpSectionKey[] = [
  "gettingStarted",
  "setup",
  "everyday",
  "rotaTime",
  "people",
  "foodSafety",
  "reports",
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
    related: ["complete-a-checklist", "build-and-publish-the-rota"],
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
    related: ["find-your-way-around"],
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
    related: ["find-your-way-around"],
  },
];

export function getGuide(slug: string): HelpGuide | undefined {
  return helpGuides.find((g) => g.slug === slug);
}

export function getShot(id: ShotId): Shot {
  return shots[id] as Shot;
}
