import { MAX_ACTIVE_AUTHORITY_LEVEL, type AuthorityLevel } from "../flags";
import { atLeast } from "../scope";
import {
  FORBIDDEN_SENSITIVITIES,
  ToolDbError,
  type AnyTool,
  type NotPermittedReason,
  type SourceRef,
  type ToolContext,
  type ToolRegistry,
  type ToolResult,
  type ToolScope,
} from "./registry";

/**
 * The policy engine. Every tool call passes through `runToolCall`, which checks, in order:
 * the tool exists; its sensitivity is allowed; every module it needs is on for the person;
 * they hold its permission key; their workspace level is at least the tool's minimum; a
 * department-scoped tool has departments to work with; it is a read tool, or writes are
 * enabled at this level; the run's authority level is within the tool's maximum; the input is
 * valid; a named property and department are ones they may access. Only then does the tool
 * run, with the person's own session (RLS). A department-scoped tool's result is checked again
 * afterwards: a row from another department refuses the whole result.
 *
 * A refusal is an explicit "not_permitted" result, never an empty one, and its message tells
 * the model to report it.
 */

const REFUSAL_TEXT: Record<NotPermittedReason, string> = {
  unknown_tool: "That tool does not exist.",
  module_off: "The module this tool needs is not switched on for this person.",
  permission: "This person does not have permission to see this information.",
  location: "This person does not have access to that property.",
  department: "This person does not have access to that department's records.",
  workspace_level: "This information is for managers; it is not available to this person.",
  sensitivity: "This information is protected and is never given to the assistant.",
  authority: "This action is above the authority level the assistant may use.",
  write_disabled: "The assistant cannot make changes; it can only recommend.",
  database_refused: "The database refused this request for this person.",
};

export function notPermitted(reason: NotPermittedReason): ToolResult {
  return {
    status: "not_permitted",
    reason,
    message: `NOT PERMITTED: ${REFUSAL_TEXT[reason]} Tell the person you could not check this; do not guess.`,
  };
}

export function canUseLocation(scope: ToolScope, locationId: string): boolean {
  return scope.permissions.has("locations.access_all") || scope.assignedLocationIds.has(locationId);
}

/** Every department (null), or the departments the person may see records of. */
export function departmentFilter(scope: ToolScope): ReadonlySet<string> | null {
  if (scope.allDepartments || scope.permissions.has("departments.access_all")) return null;
  return new Set([...scope.departmentIds, ...scope.managedDepartmentIds]);
}

/** A department-tagged record is visible: untagged (every department) or one of theirs. */
export function canUseDepartment(scope: ToolScope, departmentId: string | null): boolean {
  if (departmentId === null) return true;
  const allowed = departmentFilter(scope);
  return allowed === null || allowed.has(departmentId);
}

/**
 * Checks a department-scoped tool's data: every array row carrying `department_id` must be
 * one the person may see. Returns null when a row is outside their departments; otherwise the
 * data with the `department_id` fields removed (the model never needs the ids).
 */
export function checkDepartmentRows(
  scope: ToolScope,
  data: Record<string, unknown>,
): Record<string, unknown> | null {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (!Array.isArray(value)) {
      out[key] = value;
      continue;
    }
    const rows: unknown[] = [];
    for (const row of value) {
      if (row && typeof row === "object" && !Array.isArray(row) && "department_id" in row) {
        const { department_id: dept, ...rest } = row as Record<string, unknown>;
        if (dept !== null && typeof dept !== "string") return null;
        if (!canUseDepartment(scope, dept)) return null;
        rows.push(rest);
      } else {
        rows.push(row);
      }
    }
    out[key] = rows;
  }
  return out;
}

/** Static checks that need no input: used to decide which tools the model is even shown. */
export function staticRefusal(
  tool: AnyTool | undefined,
  scope: ToolScope,
  level: AuthorityLevel,
): NotPermittedReason | null {
  if (!tool) return "unknown_tool";
  if ((FORBIDDEN_SENSITIVITIES as readonly string[]).includes(tool.sensitivity)) {
    return "sensitivity";
  }
  if (!tool.modules.every((m) => scope.enabledModules.has(m))) return "module_off";
  if (!scope.permissions.has(tool.permission)) return "permission";
  if (!atLeast(scope.workspaceLevel, tool.minLevel)) return "workspace_level";
  if (tool.departmentScoped) {
    const allowed = departmentFilter(scope);
    if (allowed !== null && allowed.size === 0) return "department";
  }
  if (tool.access === "write" && (level < 2 || MAX_ACTIVE_AUTHORITY_LEVEL < 2)) {
    return "write_disabled";
  }
  if (level > tool.maxLevel && tool.access === "write") return "authority";
  return null;
}

/** The tools this person may use at this level (the only ones offered to the model). */
export function permittedTools(
  registry: ToolRegistry,
  scope: ToolScope,
  level: AuthorityLevel,
): AnyTool[] {
  return registry.all.filter((t) => staticRefusal(t, scope, level) === null);
}

export type ToolCallRecord = {
  tool: string;
  input: unknown;
  result: ToolResult;
  durationMs: number;
  sensitivity: string | null;
  access: string | null;
};

/**
 * Checks and runs one call. `nextSourceId` numbers the sources so answers can cite them.
 */
export async function runToolCall(
  ctx: ToolContext,
  registry: ToolRegistry,
  name: string,
  rawInput: unknown,
  level: AuthorityLevel,
  nextSourceId: () => string,
): Promise<ToolCallRecord> {
  const started = Date.now();
  const tool = registry.get(name);
  const done = (result: ToolResult): ToolCallRecord => ({
    tool: name,
    input: rawInput,
    result,
    durationMs: Date.now() - started,
    sensitivity: tool?.sensitivity ?? null,
    access: tool?.access ?? null,
  });

  const refusal = staticRefusal(tool, ctx.scope, level);
  if (refusal || !tool) return done(notPermitted(refusal ?? "unknown_tool"));

  const parsed = tool.input.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return done({
      status: "invalid_input",
      message: `Invalid input: ${parsed.error.issues.map((i) => `${i.path.join(".") || "input"} ${i.message}`).join("; ")}`,
    });
  }
  const input = parsed.data as Record<string, unknown>;
  const loc = typeof input?.locationId === "string" ? input.locationId : null;
  if (loc && !canUseLocation(ctx.scope, loc)) return done(notPermitted("location"));
  const dept = typeof input?.departmentId === "string" ? input.departmentId : null;
  if (dept && !canUseDepartment(ctx.scope, dept)) return done(notPermitted("department"));

  try {
    const out = await tool.run(ctx, parsed.data);
    let data = out.data;
    if (tool.departmentScoped) {
      const checked = checkDepartmentRows(ctx.scope, out.data);
      // A row from another department means the tool failed to filter: nothing is passed on.
      if (!checked) return done(notPermitted("department"));
      data = checked;
    }
    const sources: SourceRef[] = out.sources.map((s) => ({ ...s, id: nextSourceId(), tool: name }));
    return done({ status: "ok", data, sources });
  } catch (e) {
    if (e instanceof ToolDbError && e.code === "42501")
      return done(notPermitted("database_refused"));
    // No database detail reaches the model or the log; the call is recorded as an error.
    return done({ status: "error", message: "The records could not be read just now." });
  }
}
