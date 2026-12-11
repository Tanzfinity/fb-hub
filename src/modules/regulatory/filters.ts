import { z } from "zod";
import { NATIONS, type Nation } from "./jurisdiction";
import { DOC_TYPES, type DocType } from "./categories";

export const WORKSPACE_TABS = ["library", "updates", "obligations", "licences"] as const;
export type WorkspaceTab = (typeof WORKSPACE_TABS)[number];

export type WorkspaceFilters = {
  q?: string;
  nation?: Nation;
  type?: DocType;
  tab?: WorkspaceTab;
};

const fields = {
  q: z
    .string()
    .transform((s) => s.trim().slice(0, 100))
    .pipe(z.string().min(1)),
  nation: z.enum(NATIONS),
  type: z.enum(DOC_TYPES),
  tab: z.enum(WORKSPACE_TABS),
} as const;

type Params = Record<string, string | string[] | undefined>;

/** Workspace filters from the URL. Unknown or invalid values are dropped, never thrown. */
export function parseWorkspaceFilters(params: Params): WorkspaceFilters {
  const out: WorkspaceFilters = {};
  for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
    const raw = params[key];
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (value === undefined) continue;
    const parsed = fields[key].safeParse(value);
    if (parsed.success) (out as Record<string, unknown>)[key] = parsed.data;
  }
  return out;
}

/** A title search as an ILIKE pattern: the person's text matched literally anywhere. */
export function titlePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Page number from the URL (1-based); anything else is page 1. */
export function parsePage(raw: string | string[] | undefined): number {
  const n = Number(Array.isArray(raw) ? raw[0] : raw);
  return Number.isInteger(n) && n >= 1 && n <= 1000 ? n : 1;
}
