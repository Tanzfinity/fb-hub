import type { Nation } from "./nation";

/**
 * The catering HACCP template a property starts from (plan 2026-12-10, Task 5). It holds
 * message keys and numbers only; `translateDraft` turns the keys into the person's language
 * before the draft is saved. Every limit is a suggestion the person edits and confirms.
 *
 * Limits, read from the primary sources on 10/12/2026 (COMPLIANCE_CHECKLIST 4.13):
 * - Chill holding at 8 °C or below and hot holding at 63 °C or above: Schedule 4 of the England
 *   (2013), Wales (2006) and Northern Ireland (2006) hygiene regulations.
 * - Scotland, Schedule 4 of the Food Hygiene (Scotland) Regulations 2006: chilled food in a
 *   refrigerator or cool ventilated place (no fixed figure), hot holding above 63 °C, reheated
 *   food raised to at least 82 °C unless that would spoil it.
 * - Cooking: GOV.UK "Food hygiene for businesses" (the FSA's guidance) gives a core 70 °C for
 *   2 minutes or an equivalent; FSS CookSafe (2021) gives 75 °C or an equivalent.
 * - Reheating in England, Wales and NI: "steaming hot all the way through", the same core
 *   temperature as cooking (GOV.UK).
 */

export type HazardType = "microbiological" | "chemical" | "physical" | "allergen";
export type LimitUnit = "°C" | "minutes" | "hours" | "pH" | "other";
export type HaccpGuide = "sfbb" | "cooksafe" | "safe_catering" | "none";
export type CcpLinkType = "equipment" | "cleaning_task" | "deliveries";

export type HaccpCcp = {
  critical_limit: string;
  limit_value: number | null;
  limit_unit: LimitUnit | null;
  monitoring: string;
  frequency: string;
  responsible: string;
  corrective_action: string;
  verification: string;
  links: { type: CcpLinkType; id: string | null }[];
};

export type HaccpStep = {
  name: string;
  description: string;
  hazards: { type: HazardType; description: string; control: string }[];
  ccp: HaccpCcp | null;
};

/** The JSON passed to fs_haccp_start and fs_haccp_save_draft. */
export type HaccpDraft = {
  scope: string;
  guide: HaccpGuide;
  prerequisites: { cleaning: boolean; training: boolean; pest_control: string; equipment: boolean };
  steps: HaccpStep[];
};

const K = "haccp.template";

type StepId =
  | "delivery"
  | "chilledStorage"
  | "frozenStorage"
  | "dryStorage"
  | "preparation"
  | "cooking"
  | "cooling"
  | "reheating"
  | "hotHolding"
  | "chilledDisplay"
  | "serving";

type CcpSpec = {
  /** Limit for England, Wales and Northern Ireland, and for Scotland. */
  limit: number | null;
  scotland: number | null;
  /** Scotland has its own critical-limit wording. */
  scotlandText: boolean;
  links: CcpLinkType[];
};

const STEPS: { id: StepId; hazards: HazardType[]; ccp: CcpSpec | null }[] = [
  {
    id: "delivery",
    hazards: ["microbiological", "physical", "allergen"],
    ccp: { limit: 8, scotland: null, scotlandText: true, links: ["deliveries"] },
  },
  {
    id: "chilledStorage",
    hazards: ["microbiological", "allergen"],
    ccp: { limit: 8, scotland: null, scotlandText: true, links: [] },
  },
  { id: "frozenStorage", hazards: ["microbiological"], ccp: null },
  { id: "dryStorage", hazards: ["physical", "chemical"], ccp: null },
  { id: "preparation", hazards: ["microbiological", "allergen", "physical"], ccp: null },
  {
    id: "cooking",
    hazards: ["microbiological"],
    ccp: { limit: 70, scotland: 75, scotlandText: true, links: [] },
  },
  {
    id: "cooling",
    hazards: ["microbiological"],
    ccp: { limit: 8, scotland: null, scotlandText: true, links: [] },
  },
  {
    id: "reheating",
    hazards: ["microbiological"],
    ccp: { limit: 70, scotland: 82, scotlandText: true, links: [] },
  },
  {
    id: "hotHolding",
    hazards: ["microbiological"],
    ccp: { limit: 63, scotland: 63, scotlandText: true, links: [] },
  },
  {
    id: "chilledDisplay",
    hazards: ["microbiological"],
    ccp: { limit: 8, scotland: null, scotlandText: true, links: [] },
  },
  { id: "serving", hazards: ["microbiological", "allergen"], ccp: null },
];

const GUIDES: Record<Nation, HaccpGuide> = {
  england: "sfbb",
  wales: "sfbb",
  northern_ireland: "safe_catering",
  scotland: "cooksafe",
};

/** The catering template for a property in this nation, with message keys for its text. */
export function cateringTemplate(nation: Nation): HaccpDraft {
  const scot = nation === "scotland";
  return {
    scope: `${K}.scope`,
    guide: GUIDES[nation],
    prerequisites: { cleaning: false, training: false, pest_control: "", equipment: false },
    steps: STEPS.map(({ id, hazards, ccp }) => {
      const s = `${K}.steps.${id}`;
      return {
        name: `${s}.name`,
        description: `${s}.description`,
        hazards: hazards.map((type) => ({
          type,
          description: `${s}.hazards.${type}.description`,
          control: `${s}.hazards.${type}.control`,
        })),
        ccp: ccp && {
          critical_limit: `${s}.ccp.${scot && ccp.scotlandText ? "criticalLimitScotland" : "criticalLimit"}`,
          limit_value: scot ? ccp.scotland : ccp.limit,
          limit_unit: (scot ? ccp.scotland : ccp.limit) === null ? null : "°C",
          monitoring: `${s}.ccp.monitoring`,
          frequency: `${s}.ccp.frequency`,
          responsible: `${s}.ccp.responsible`,
          corrective_action: `${s}.ccp.correctiveAction`,
          verification: `${s}.ccp.verification`,
          links: ccp.links.map((type) => ({ type, id: null })),
        },
      };
    }),
  };
}

/** Replaces every message key in a template draft with its text (keys are relative to foodSafety). */
export function translateDraft(draft: HaccpDraft, t: (key: string) => string): HaccpDraft {
  return {
    ...draft,
    scope: t(draft.scope),
    prerequisites: { ...draft.prerequisites },
    steps: draft.steps.map((step) => ({
      name: t(step.name),
      description: t(step.description),
      hazards: step.hazards.map((h) => ({
        type: h.type,
        description: t(h.description),
        control: t(h.control),
      })),
      ccp: step.ccp && {
        ...step.ccp,
        critical_limit: t(step.ccp.critical_limit),
        monitoring: t(step.ccp.monitoring),
        frequency: t(step.ccp.frequency),
        responsible: t(step.ccp.responsible),
        corrective_action: t(step.ccp.corrective_action),
        verification: t(step.ccp.verification),
        links: step.ccp.links.map((l) => ({ ...l })),
      },
    })),
  };
}
