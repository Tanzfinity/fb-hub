import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

/** runAction's failure logging: one redacted JSON line with ids, never input values. */
const state = vi.hoisted(() => ({ permissions: new Set<string>(["rota.manage"]) }));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/tenancy", async () => {
  const { ForbiddenError } = await import("@/core/permissions");
  return {
    getWorkspace: async () => ({
      organisation: { id: "org-1", slug: "acme" },
      permissions: state.permissions,
      enabledModules: new Set(["rota"]),
    }),
    requirePermission: (ws: { permissions: Set<string> }, p: string) => {
      if (!ws.permissions.has(p)) throw new ForbiddenError(p as never);
    },
  };
});
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));

const { runAction, throwDbError, ActionError } = await import("./server-action");

function form() {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  fd.set("password", "hunter2");
  fd.set("note", "private staff note");
  return fd;
}

let err: ReturnType<typeof vi.spyOn>;
let out: ReturnType<typeof vi.spyOn>;
const lines = (): Record<string, unknown>[] =>
  err.mock.calls.map((c: unknown[]) => JSON.parse(String(c[0])) as Record<string, unknown>);

beforeEach(() => {
  vi.stubEnv("LOG_LEVEL", "info");
  err = vi.spyOn(console, "error").mockImplementation(() => {});
  out = vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  err.mockRestore();
  out.mockRestore();
  vi.unstubAllEnvs();
});

describe("runAction logging", () => {
  it("logs an unexpected failure once, with correlation ids and no input values", async () => {
    const res = await runAction(
      form(),
      { namespace: "actions", module: "rota", permissions: ["rota.manage" as never] },
      async () => {
        throw new Error("could not save for someone@example.com");
      },
    );
    expect(res.status).toBe("error");
    const logged = lines();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      level: "error",
      msg: "action.failed",
      action: "actions",
      module: "rota",
      orgSlug: "acme",
      organisationId: "org-1",
      error: { name: "Error", message: "could not save for [email]" },
    });
    expect(logged[0].requestId).toMatch(/^[0-9a-f-]{36}$/);
    const raw = String(err.mock.calls[0][0]);
    expect(raw).not.toContain("hunter2");
    expect(raw).not.toContain("private staff note");
    expect(raw).not.toContain("someone@example.com");
  });

  it("logs a refused permission as a warning", async () => {
    state.permissions = new Set();
    const res = await runAction(
      form(),
      { namespace: "actions", permissions: ["rota.manage" as never] },
      async () => {},
    );
    state.permissions = new Set(["rota.manage"]);
    expect(res.status).toBe("error");
    expect(lines()).toEqual([
      expect.objectContaining({
        level: "warn",
        msg: "action.forbidden",
        permissions: ["rota.manage"],
      }),
    ]);
  });

  it("does not log successes or user-facing errors at the default level", async () => {
    await runAction(form(), { namespace: "actions" }, async () => {});
    await runAction(form(), { namespace: "actions" }, async () => {
      throw new ActionError("Name is required");
    });
    expect(err).not.toHaveBeenCalled();
    expect(out).not.toHaveBeenCalled();
  });

  it("gives database errors raised inside the action the action's request id", async () => {
    await runAction(form(), { namespace: "actions" }, async () => {
      await throwDbError({
        code: "XX000",
        message: "internal",
        details: "Key (email)=(a@b.test)",
        hint: "",
      } as never);
    });
    const logged = lines();
    expect(logged.map((l) => l.msg)).toEqual(["action.db_error"]);
    expect(logged[0]).toMatchObject({ code: "XX000", organisationId: "org-1" });
    expect(logged[0].requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.stringify(logged[0])).not.toContain("a@b.test");
  });
});

describe("runAction retry flag", () => {
  it("marks passing database failures (timeouts) as worth retrying", async () => {
    const r = await runAction(form(), { namespace: "actions" }, async () => {
      await throwDbError({ code: "57014", message: "timeout", details: "", hint: "" } as never);
    });
    expect(r).toMatchObject({ status: "error", retry: true });
  });

  it("marks unexpected failures as worth retrying", async () => {
    const r = await runAction(form(), { namespace: "actions" }, async () => {
      throw new Error("fetch failed");
    });
    expect(r).toMatchObject({ status: "error", retry: true });
  });

  it("does not retry definite refusals", async () => {
    const refused = await runAction(form(), { namespace: "actions" }, async () => {
      await throwDbError({ code: "P0001", message: "Not allowed", details: "", hint: "" } as never);
    });
    expect(refused.retry).toBeUndefined();
    const invalid = await runAction(form(), { namespace: "actions" }, async () => {
      throw new ActionError("Bad value");
    });
    expect(invalid.retry).toBeUndefined();
  });
});
