import { beforeEach, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

const h = vi.hoisted(() => ({
  answer: { data: null as unknown, error: null as unknown },
  calls: [] as unknown[][],
  revalidated: 0,
  logged: [] as unknown[][],
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => h.revalidated++ }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (n: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: n as "app" }),
}));
vi.mock("@/lib/log", () => {
  const log: Record<string, unknown> = {};
  for (const level of ["debug", "info", "warn", "error"])
    log[level] = (...a: unknown[]) => h.logged.push([level, ...a]);
  log.child = () => log;
  return {
    logger: log,
    getLogger: () => log,
    newRequestId: () => "r",
    withLogger: (_: unknown, f: () => unknown) => f(),
  };
});
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (...a: unknown[]) => {
      h.calls.push(a);
      return h.answer;
    },
  }),
}));
vi.mock("@/core/tenancy", () => ({
  getWorkspace: async () => ({
    organisation: { id: "org", slug: "x" },
    // HR & Pay is off for this person's department: they can still speak up.
    enabledModules: new Set(),
    permissions: new Set(),
  }),
  requirePermission: () => {
    throw new Error("nobody needs a permission to speak up");
  },
}));

import { readWithCode, replyToReport, sendReport } from "./speak-up-actions";

const id = "11111111-1111-4111-8111-111111111111";
const report = {
  clientId: id,
  kind: "harassment" as const,
  locationId: id,
  about: [{ name: "Daniel Frost" }],
  reader: id,
  text: "He keeps making remarks",
  nameless: true,
};
beforeEach(() => {
  h.answer = { data: { sent: true, code: "AAAA-BBBB" }, error: null };
  h.calls = [];
  h.logged = [];
  h.revalidated = 0;
});

it("a report without a name gives its code and touches no other page", async () => {
  expect(await sendReport("x", report)).toMatchObject({ status: "success", value: "AAAA-BBBB" });
  expect(h.revalidated).toBe(0);
  await sendReport("x", { ...report, nameless: false });
  expect(h.revalidated).toBe(1);
});

it("nothing that was written reaches the log, whatever goes wrong", async () => {
  for (const error of [
    { code: "P0002", message: "Not found." },
    { code: "P0001", message: "Choose the property." },
    { code: "XX000", message: "He keeps making remarks" },
    { code: "23514", message: "He keeps making remarks", details: "Daniel Frost" },
  ]) {
    h.answer = { data: null, error };
    const result = await sendReport("x", report);
    expect(result.status).toBe("error");
    expect(result.message).not.toContain("remarks");
  }
  h.answer = { data: { sent: false, why: "reader" }, error: null };
  expect((await sendReport("x", report)).message).toContain("Nothing was sent");
  expect(JSON.stringify(h.logged)).not.toMatch(/remarks|Frost|AAAA|1111/);
});

it("an unknown reason and a wrong code still say something plain", async () => {
  h.answer = { data: { sent: false, why: "something new" }, error: null };
  expect((await replyToReport("x", { code: "AAAA-BBBB" }, "Hello")).message).toContain(
    "Nothing was sent",
  );
  // Sent again after a lost answer, with the box ticked: the first one arrived with a name, and the page says so.
  h.answer = { data: { sent: false, why: "already" }, error: null };
  const again = await sendReport("x", report);
  expect(again.value).toBeUndefined();
  expect(again.message).toContain("with your name on it");
  h.answer = { data: { sent: true, code: "AAAA-BBBB", changed: true }, error: null };
  expect(await sendReport("x", report)).toMatchObject({
    value: "AAAA-BBBB",
    warning: expect.stringContaining("What you changed after it was not sent"),
  });
  h.answer = { data: { found: false }, error: null };
  expect((await readWithCode("x", "AAAA-BBBB")).message).toContain("No report has this code");
  expect(h.logged.filter((l) => l[0] !== "debug")).toEqual([]);
});
