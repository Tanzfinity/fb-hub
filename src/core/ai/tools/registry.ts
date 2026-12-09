import { z } from "zod";
import type { Supabase } from "@/core/server-action";
import type { ModuleKey } from "@/core/modules";
import type { PermissionKey } from "@/core/permissions";
import type { AuthorityLevel } from "../flags";
import { WORKSPACE_LEVELS, type WorkspaceLevel } from "../scope";
import type { AiToolSpec } from "../types";

/**
 * The AI Core tool registry. A tool is a typed, permissioned window onto an EXISTING query or
 * database function. Every tool declares what it needs and how sensitive its data is, and the
 * policy engine (./policy.ts) checks all of it on every call, with the asking person's own
 * Supabase session (RLS applies; there is no service-role client anywhere in the app).
 */

/** Data sensitivity. HR & pay and health data are never sent to a model: no tool may carry them. */
export const SENSITIVITIES = ["operational", "personal", "hr_pay", "health"] as const;
export type Sensitivity = (typeof SENSITIVITIES)[number];
export const FORBIDDEN_SENSITIVITIES: readonly Sensitivity[] = ["hr_pay", "health"];
export type AllowedSensitivity = Exclude<Sensitivity, "hr_pay" | "health">;

export type ToolAccess = "read" | "write";

/** Who is asking, resolved from their session (workspace_context), never from the model. */
export type ToolScope = {
  organisationId: string;
  userId: string;
  /** The person's membership in this business (their own rota, leave and requests). */
  membershipId: string;
  /** The person's role id (tasks and procedures aimed at their role); null if unknown. */
  roleId: string | null;
  permissions: ReadonlySet<string>;
  enabledModules: ReadonlySet<string>;
  assignedLocationIds: ReadonlySet<string>;
  /** The property the person is working in (null: all their properties). */
  locationId: string | null;
  /** Today in London, YYYY-MM-DD. */
  today: string;
  /** management, department or staff, from permissions and assignments (../scope.ts). */
  workspaceLevel: WorkspaceLevel;
  /** Every department at their properties (departments.access_all and similar). */
  allDepartments: boolean;
  /** Departments the person is assigned to. */
  departmentIds: ReadonlySet<string>;
  /** Departments the person manages (empty for staff). */
  managedDepartmentIds: ReadonlySet<string>;
};

export type ToolContext = { scope: ToolScope; db: Supabase };

/** Where a fact came from, so every answer can cite it. */
export type SourceRef = {
  /** Stable within a run, e.g. "S1"; assigned by the orchestrator. */
  id: string;
  kind: "function" | "table";
  /** The database function or table read. */
  name: string;
  /** The tool that read it. */
  tool: string;
  period: { from: string; to: string } | null;
  locationId: string | null;
  /** Rows summarised. */
  rows: number;
  /** In-app page the person can open to check, relative to /app/{slug}. */
  path: string | null;
};

export type ToolOutput = {
  data: Record<string, unknown>;
  sources: Omit<SourceRef, "id" | "tool">[];
};

export const NOT_PERMITTED_REASONS = [
  "unknown_tool",
  "module_off",
  "permission",
  "location",
  "department",
  "workspace_level",
  "sensitivity",
  "authority",
  "write_disabled",
  "database_refused",
] as const;
export type NotPermittedReason = (typeof NOT_PERMITTED_REASONS)[number];

export type ToolResult =
  | { status: "ok"; data: Record<string, unknown>; sources: SourceRef[] }
  | { status: "not_permitted"; reason: NotPermittedReason; message: string }
  | { status: "invalid_input"; message: string }
  | { status: "error"; message: string };

export type ToolDefinition<S extends z.ZodType = z.ZodType> = {
  name: string;
  description: string;
  input: S;
  /** Every module listed must be switched on for the person (central entitlements). */
  modules: readonly ModuleKey[];
  /** has_permission() key the person must hold. */
  permission: PermissionKey;
  sensitivity: AllowedSensitivity;
  access: ToolAccess;
  /** The highest authority level this tool may run at. Read tools: 1. */
  maxLevel: AuthorityLevel;
  /**
   * The lowest workspace level offered this tool, checked on top of the permission. The level
   * is derived in scope.ts; no single slipped permission lifts a team member above staff, and
   * supervisor-grade keys never reach management (see scope.ts for the exact rule and limits).
   */
  minLevel: WorkspaceLevel;
  /**
   * The tool returns department-tagged rows. It must filter them with `departmentFilter()` and
   * put each row's `department_id` in its data; the policy engine refuses the result if any row
   * is outside the person's departments, then removes the ids before the model sees them.
   *
   * Convention, not a deep check (review M2): `checkDepartmentRows()` only looks at top-level
   * array rows that carry a `department_id` key. Nested arrays, single objects and rows with
   * another key name are passed through unchecked, and tools with `departmentScoped: false`
   * are not checked at all. A department-scoped tool must therefore return its rows as a
   * top-level array with `department_id` on each, and filter them itself; RLS remains the
   * real boundary.
   */
  departmentScoped: boolean;
  run: (ctx: ToolContext, input: z.infer<S>) => Promise<ToolOutput>;
};

export type AnyTool = ToolDefinition<z.ZodType>;

const NAME = /^[a-z][a-z0-9_]{2,47}$/;

/**
 * Declares a tool. Refuses, at definition time, anything the governance rules forbid: HR & pay
 * or health data, a write tool that claims Level 1, a bad name.
 */
export function defineTool<S extends z.ZodType>(tool: ToolDefinition<S>): ToolDefinition<S> {
  if (!NAME.test(tool.name)) throw new Error(`AI tool name not allowed: ${tool.name}`);
  if ((FORBIDDEN_SENSITIVITIES as readonly string[]).includes(tool.sensitivity)) {
    throw new Error(`AI tools may not carry ${tool.sensitivity} data: ${tool.name}`);
  }
  if (!(SENSITIVITIES as readonly string[]).includes(tool.sensitivity)) {
    throw new Error(`Unknown sensitivity on ${tool.name}`);
  }
  if (tool.access === "write" && tool.maxLevel < 2) {
    throw new Error(`A write tool needs Level 2 or above: ${tool.name}`);
  }
  if (!(WORKSPACE_LEVELS as readonly string[]).includes(tool.minLevel)) {
    throw new Error(`Unknown workspace level on ${tool.name}`);
  }
  if (typeof tool.departmentScoped !== "boolean") {
    throw new Error(`Say whether ${tool.name} returns department data`);
  }
  if (tool.access === "read" && tool.maxLevel !== 1) {
    // Read tools are Recommend-level by definition; a higher level would mean nothing.
    throw new Error(`A read tool runs at Level 1: ${tool.name}`);
  }
  return tool;
}

export type ToolRegistry = {
  all: readonly AnyTool[];
  get(name: string): AnyTool | undefined;
};

export function createRegistry(tools: readonly AnyTool[]): ToolRegistry {
  const byName = new Map<string, AnyTool>();
  for (const t of tools) {
    defineTool(t);
    if (byName.has(t.name)) throw new Error(`Duplicate AI tool: ${t.name}`);
    byName.set(t.name, t);
  }
  return { all: [...byName.values()], get: (name) => byName.get(name) };
}

/** The tool as the model sees it. */
export function toolSpec(tool: AnyTool): AiToolSpec {
  const schema = z.toJSONSchema(tool.input) as Record<string, unknown>;
  delete schema.$schema;
  return { name: tool.name, description: tool.description, inputSchema: schema };
}

/** A database error, carrying its SQLSTATE so a refusal (42501) is reported as one. */
export class ToolDbError extends Error {
  constructor(
    public readonly code: string | undefined,
    message: string,
  ) {
    super(message);
    this.name = "ToolDbError";
  }
}

/** Unwraps a Supabase response: an error is thrown, never turned into an empty result. */
export function unwrap<T>(res: {
  data: T | null;
  error: { code?: string; message: string } | null;
}): T {
  if (res.error) throw new ToolDbError(res.error.code, res.error.message);
  if (res.data === null || res.data === undefined) {
    throw new ToolDbError(undefined, "No data returned");
  }
  return res.data;
}
