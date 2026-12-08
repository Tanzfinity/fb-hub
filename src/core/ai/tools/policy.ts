import { MAX_ACTIVE_AUTHORITY_LEVEL, type AuthorityLevel } from "../flags";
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
 * they hold its permission key; it is a read tool, or writes are enabled at this level; the
 * run's authority level is within the tool's maximum; the input is valid; a named property is
 * one they may access. Only then does the tool run, with the person's own session (RLS).
 *
 * A refusal is an explicit "not_permitted" result, never an empty one, and its message tells
 * the model to report it.
 */

const REFUSAL_TEXT: Record<NotPermittedReason, string> = {
  unknown_tool: "That tool does not exist.",
  module_off: "The module this tool needs is not switched on for this person.",
  permission: "This person does not have permission to see this information.",
  location: "This person does not have access to that property.",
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

  try {
    const out = await tool.run(ctx, parsed.data);
    const sources: SourceRef[] = out.sources.map((s) => ({ ...s, id: nextSourceId(), tool: name }));
    return done({ status: "ok", data: out.data, sources });
  } catch (e) {
    if (e instanceof ToolDbError && e.code === "42501")
      return done(notPermitted("database_refused"));
    // No database detail reaches the model or the log; the call is recorded as an error.
    return done({ status: "error", message: "The records could not be read just now." });
  }
}
