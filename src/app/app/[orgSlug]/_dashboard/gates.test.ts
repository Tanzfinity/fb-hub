import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));

import type { Workspace } from "@/core/tenancy";
import { gates } from "./gates";

const ws = (modules: string[], permissions: string[]) =>
  ({ enabledModules: new Set(modules), permissions: new Set(permissions) }) as unknown as Workspace;

describe("gates.copilot", () => {
  it("needs the Assistant module on and the Copilot permission", () => {
    expect(gates.copilot(ws(["assistant"], ["assistant.copilot"]))).toBe(true);
    expect(gates.copilot(ws([], ["assistant.copilot"]))).toBe(false);
    expect(gates.copilot(ws(["assistant"], ["assistant.ask"]))).toBe(false);
    expect(gates.copilot(ws(["assistant"], ["assistant.manage"]))).toBe(false);
  });
});
