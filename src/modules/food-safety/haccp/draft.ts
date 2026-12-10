import { z } from "zod";
import type { HaccpDraft } from "./template";

/** Limits from the fs_haccp_* tables (migration 20261213001200). */
export const DRAFT_LIMITS = {
  steps: 40,
  hazards: 20,
  links: 10,
  scope: 2000,
  name: 120,
  description: 1000,
  hazardText: 500,
  pestControl: 300,
  ccp: {
    critical_limit: 300,
    monitoring: 500,
    frequency: 120,
    responsible: 120,
    corrective_action: 500,
    verification: 500,
  },
} as const;

/** CCP fields that must be filled in before a version can be published. */
export const REQUIRED_CCP_FIELDS = [
  "critical_limit",
  "monitoring",
  "frequency",
  "responsible",
  "corrective_action",
] as const;

export type DraftError = { path: string; key: string };

/**
 * Checks a draft before it is saved or published, with the database's own rules, so the
 * builder can point at each field. Keys are relative to foodSafety.
 */
export function validateDraft(d: HaccpDraft): { ok: true } | { ok: false; errors: DraftError[] } {
  const errors: DraftError[] = [];
  const tooLong = (path: string, value: string, max: number) => {
    if (value.length > max) errors.push({ path, key: "haccp.errors.tooLong" });
  };
  tooLong("scope", d.scope, DRAFT_LIMITS.scope);
  tooLong("prerequisites.pest_control", d.prerequisites.pest_control, DRAFT_LIMITS.pestControl);
  if (!d.steps.length) errors.push({ path: "steps", key: "haccp.errors.noSteps" });
  if (d.steps.length > DRAFT_LIMITS.steps)
    errors.push({ path: "steps", key: "haccp.errors.tooMany" });
  d.steps.forEach((step, i) => {
    const p = `steps.${i}`;
    if (!step.name.trim()) errors.push({ path: `${p}.name`, key: "haccp.errors.required" });
    tooLong(`${p}.name`, step.name, DRAFT_LIMITS.name);
    tooLong(`${p}.description`, step.description, DRAFT_LIMITS.description);
    if (step.hazards.length > DRAFT_LIMITS.hazards) {
      errors.push({ path: `${p}.hazards`, key: "haccp.errors.tooMany" });
    }
    step.hazards.forEach((h, j) => {
      tooLong(`${p}.hazards.${j}.description`, h.description, DRAFT_LIMITS.hazardText);
      tooLong(`${p}.hazards.${j}.control`, h.control, DRAFT_LIMITS.hazardText);
    });
    const ccp = step.ccp;
    if (!ccp) return;
    for (const field of REQUIRED_CCP_FIELDS) {
      if (!ccp[field].trim())
        errors.push({ path: `${p}.ccp.${field}`, key: "haccp.errors.required" });
    }
    for (const [field, max] of Object.entries(DRAFT_LIMITS.ccp)) {
      tooLong(`${p}.ccp.${field}`, ccp[field as keyof typeof DRAFT_LIMITS.ccp], max);
    }
    if (ccp.links.length > DRAFT_LIMITS.links) {
      errors.push({ path: `${p}.ccp.links`, key: "haccp.errors.tooMany" });
    }
  });
  return errors.length ? { ok: false, errors } : { ok: true };
}

/** Moves a step (up or down by any distance); a move past either end changes nothing. */
export function moveStep(d: HaccpDraft, from: number, to: number): HaccpDraft {
  if (from < 0 || from >= d.steps.length || to < 0 || to >= d.steps.length || from === to) {
    return d;
  }
  const steps = [...d.steps];
  const [step] = steps.splice(from, 1);
  steps.splice(to, 0, step);
  return { ...d, steps };
}

const text = (max: number) => z.string().max(max);

/** The shape a draft must have before it reaches the database (the server actions parse it). */
export const draftSchema = z.object({
  scope: text(DRAFT_LIMITS.scope),
  guide: z.enum(["sfbb", "cooksafe", "safe_catering", "none"]),
  prerequisites: z.object({
    cleaning: z.boolean(),
    training: z.boolean(),
    pest_control: text(DRAFT_LIMITS.pestControl),
    equipment: z.boolean(),
  }),
  steps: z
    .array(
      z.object({
        name: text(DRAFT_LIMITS.name),
        description: text(DRAFT_LIMITS.description),
        hazards: z
          .array(
            z.object({
              type: z.enum(["microbiological", "chemical", "physical", "allergen"]),
              description: text(DRAFT_LIMITS.hazardText),
              control: text(DRAFT_LIMITS.hazardText),
            }),
          )
          .max(DRAFT_LIMITS.hazards),
        ccp: z
          .object({
            critical_limit: text(DRAFT_LIMITS.ccp.critical_limit),
            limit_value: z.number().finite().gt(-1000000).lt(1000000).nullable(),
            limit_unit: z.enum(["°C", "minutes", "hours", "pH", "other"]).nullable(),
            monitoring: text(DRAFT_LIMITS.ccp.monitoring),
            frequency: text(DRAFT_LIMITS.ccp.frequency),
            responsible: text(DRAFT_LIMITS.ccp.responsible),
            corrective_action: text(DRAFT_LIMITS.ccp.corrective_action),
            verification: text(DRAFT_LIMITS.ccp.verification),
            links: z
              .array(
                z.object({
                  type: z.enum(["equipment", "cleaning_task", "deliveries"]),
                  id: z.uuid().nullable(),
                }),
              )
              .max(DRAFT_LIMITS.links),
          })
          .nullable(),
      }),
    )
    .max(DRAFT_LIMITS.steps),
}) satisfies z.ZodType<HaccpDraft>;

/**
 * The errors that stop a draft being saved (the database's own limits). An unfinished
 * critical control point or an empty step list can be saved; they stop publishing only.
 */
export function draftSaveErrors(d: HaccpDraft): DraftError[] {
  const result = validateDraft(d);
  if (result.ok) return [];
  return result.errors.filter(
    (e) =>
      e.key !== "haccp.errors.noSteps" &&
      !(e.key === "haccp.errors.required" && /\.ccp\./.test(e.path)),
  );
}
