import type { WorkspaceLevel } from "../scope";
import { OPERATIONAL_TOOLS } from "./operational";
import { createRegistry, type AnyTool, type ToolRegistry } from "./registry";
import { STAFF_TOOLS } from "./staff";

/**
 * The tools the assistant may offer a person, by their workspace level (derived in scope.ts
 * from permissions and assignments, never role names):
 * - staff: exactly the four staff tools, about the person only (my shifts, my tasks, my
 *   requests, procedures for me), never an operational or management tool;
 * - department and management: the operational tools plus the staff tools.
 * The policy engine (policy.ts) then checks each tool's module, permission and minimum level
 * again on every call, and the database's tool list (private.ai_core_tools) must name it.
 */
export function assistantRegistry(level: WorkspaceLevel): ToolRegistry {
  const tools: readonly AnyTool[] =
    level === "staff"
      ? (STAFF_TOOLS as unknown as AnyTool[])
      : ([...OPERATIONAL_TOOLS, ...STAFF_TOOLS] as unknown as AnyTool[]);
  return createRegistry(tools);
}
