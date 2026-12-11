import { z } from "zod";

/**
 * Personal workspace preferences and organisation templates: the pure part (no server code, safe
 * in client components). A preference or template can only reorder or hide items the person is
 * already allowed; it never grants anything. Access is decided elsewhere (permissions, modules,
 * RLS) before a list of items reaches applyPreference.
 */

/** Surfaces a preference or template can apply to. Mirrors the CHECK on member_preferences.surface. */
export const SURFACE_PATTERN =
  /^(dashboard|phone_tabs|shortcuts|landing|page:[a-z0-9][a-z0-9_/-]{0,119})$/;
export const surfaceSchema = z.string().regex(SURFACE_PATTERN);
export type Surface = z.infer<typeof surfaceSchema>;

/**
 * Limit for a saved preference (JSON.stringify length in bytes). The database refuses anything
 * over 16 KB as jsonb text, which can be slightly longer than JSON.stringify; 12 KB leaves room.
 */
export const MAX_PREFERENCE_BYTES = 12 * 1024;

/** Most view options one page can keep in `values`. */
export const MAX_PREFERENCE_VALUES = 50;

/** Card, tab or shortcut keys. Mirrors the mandatory_keys check on workspace_templates. */
const itemKey = z.string().regex(/^[a-z][a-z0-9_:./-]{0,79}$/);

export const preferenceDocSchema = z
  .strictObject({
    order: z.array(itemKey).max(100).optional(),
    hidden: z.array(itemKey).max(100).optional(),
    /** Cards shown full width (pages with card sizes; the rest are half width). */
    wide: z.array(itemKey).max(100).optional(),
    /** Landing page (an app path under the workspace, e.g. "rota/me"). */
    path: z
      .string()
      .regex(/^[a-z0-9][a-z0-9_/-]{0,119}$/)
      .optional(),
    /** Small view options for a page (filters, density, ...). */
    values: z
      .record(
        z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
        z.union([z.string().max(500), z.number(), z.boolean(), z.null()]),
      )
      /** Many tiny keys grow most as jsonb text; 50 keeps a valid document well under 16 KB. */
      .refine((o) => Object.keys(o).length <= MAX_PREFERENCE_VALUES, { message: "tooMany" })
      .optional(),
  })
  .refine((doc) => new TextEncoder().encode(JSON.stringify(doc)).length <= MAX_PREFERENCE_BYTES, {
    message: "tooLarge",
  });
export type PreferenceDoc = z.infer<typeof preferenceDocSchema>;

/** The part of a preference or template that shapes a list. */
export type LayoutDoc = { order?: string[]; hidden?: string[]; wide?: string[] };

/**
 * Applies a preference to the items the person may see. It can only reorder or hide items already
 * in `allowed`:
 * - keys in `pref.order` come first, in that order; every other allowed item follows in its
 *   original order (so items added later still appear);
 * - keys in `pref.hidden` are removed, except mandatory keys;
 * - unknown or not-allowed keys, duplicates and malformed values are ignored.
 * Returns the original item objects; never adds one.
 */
export function applyPreference<T extends { key: string }>(
  allowed: T[],
  pref: LayoutDoc | null,
  mandatory: string[],
): T[] {
  const byKey = new Map<string, T>();
  for (const item of allowed) if (!byKey.has(item.key)) byKey.set(item.key, item);
  const order = keyList(pref?.order);
  const mandatorySet = new Set(mandatory);
  const hidden = new Set(keyList(pref?.hidden).filter((k) => !mandatorySet.has(k)));

  const out: T[] = [];
  const placed = new Set<string>();
  for (const key of order) {
    const item = byKey.get(key);
    if (item && !placed.has(key)) {
      placed.add(key);
      out.push(item);
    }
  }
  for (const [key, item] of byKey) {
    if (!placed.has(key)) {
      placed.add(key);
      out.push(item);
    }
  }
  return out.filter((item) => !hidden.has(item.key));
}

function keyList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((k): k is string => typeof k === "string") : [];
}

export type TemplateScope = "organisation" | "role" | "department_kind" | "job_position";
export type TemplateRow = {
  scope: TemplateScope;
  scope_key: string;
  doc: unknown;
  mandatory_keys: string[];
};
export type ResolvedTemplate = {
  doc: LayoutDoc | null;
  /** Keys nobody can hide: every applicable template's mandatory keys. */
  mandatoryKeys: string[];
  /** The scope of the template whose layout is used, or null when none applies. */
  source: TemplateScope | null;
};
export type TemplateSubject = {
  roleId: string;
  departmentKinds: Iterable<string>;
  jobPositionIds: Iterable<string>;
};

const SCOPE_ORDER: TemplateScope[] = ["organisation", "role", "department_kind", "job_position"];

/**
 * Picks the organisation template for one surface: organisation → role → department kind → job
 * position, the most specific that applies wins. With several department kinds or positions the
 * first by key is used, so the result is stable. Mandatory keys are collected from every template
 * that applies.
 */
export function resolveTemplate(rows: TemplateRow[], who: TemplateSubject): ResolvedTemplate {
  const keys: Record<TemplateScope, Set<string>> = {
    organisation: new Set([""]),
    role: new Set([who.roleId]),
    department_kind: new Set(who.departmentKinds),
    job_position: new Set(who.jobPositionIds),
  };
  const applicable = rows
    .filter((r) => keys[r.scope]?.has(r.scope_key))
    .sort(
      (a, b) =>
        SCOPE_ORDER.indexOf(a.scope) - SCOPE_ORDER.indexOf(b.scope) ||
        (a.scope_key < b.scope_key ? -1 : a.scope_key > b.scope_key ? 1 : 0),
    );
  if (applicable.length === 0) return { doc: null, mandatoryKeys: [], source: null };
  const mostSpecific = SCOPE_ORDER.indexOf(applicable[applicable.length - 1].scope);
  const chosen = applicable.find((r) => SCOPE_ORDER.indexOf(r.scope) === mostSpecific)!;
  const mandatoryKeys = [...new Set(applicable.flatMap((r) => keyList(r.mandatory_keys)))];
  return { doc: asLayout(chosen.doc), mandatoryKeys, source: chosen.scope };
}

function asLayout(doc: unknown): LayoutDoc | null {
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return null;
  const d = doc as Record<string, unknown>;
  const layout: LayoutDoc = {};
  if (Array.isArray(d.order)) layout.order = keyList(d.order);
  if (Array.isArray(d.hidden)) layout.hidden = keyList(d.hidden);
  return layout;
}

function isEmptyLayout(pref: LayoutDoc | null): boolean {
  return !pref || (keyList(pref.order).length === 0 && keyList(pref.hidden).length === 0);
}

/**
 * The list a person sees: their own preference when they have one, otherwise the organisation
 * template; mandatory keys from the templates always stay.
 */
export function layoutFor<T extends { key: string }>(
  allowed: T[],
  template: ResolvedTemplate,
  pref: LayoutDoc | null,
): T[] {
  return applyPreference(
    allowed,
    isEmptyLayout(pref) ? template.doc : pref,
    template.mandatoryKeys,
  );
}
