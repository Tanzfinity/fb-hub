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
  log.child = (...a: unknown[]) => {
    h.logged.push(["child", ...a]);
    return log;
  };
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
    enabledModules: new Set(["hr_pay"]),
    permissions: new Set(),
  }),
  requirePermission: () => {
    throw new Error("nobody needs a permission for their own pages");
  },
}));

import { answerSurvey, askHr, sendThanks } from "./actions";

const id = "11111111-1111-4111-8111-111111111111";
beforeEach(() => {
  h.answer = { data: { sent: true }, error: null };
  h.calls = [];
  h.logged = [];
  h.revalidated = 0;
});

it("sends the answers in order and refreshes nothing", async () => {
  expect((await answerSurvey("x", id, [4, null, "Secret words"])).status).toBe("success");
  expect(h.calls).toEqual([
    ["hr_survey_answer", { p_survey: id, p_answers: [4, null, "Secret words"] }],
  ]);
  expect(h.revalidated).toBe(0);
});

it("writes no answer to the app's log, also when it fails", async () => {
  for (const code of ["P0002", "P0001", "XX000", "42501"]) {
    h.answer = { data: null, error: { code, message: "Something about Secret words" } };
    expect((await answerSurvey("x", id, ["Secret words"])).status).toBe("error");
  }
  expect(JSON.stringify(h.logged)).not.toMatch(/Secret|11111111/);
});

it("asks for one answer at least and refuses a wrong shape before the database", async () => {
  for (const a of [[null, "  "], [], [5], [1.5], Array(6).fill(1)])
    expect((await answerSurvey("x", id, a)).status).toBe("error");
  expect(h.calls).toEqual([]);
});

it("says why when it was not taken", async () => {
  h.answer.data = { sent: false, why: "done" };
  expect((await answerSurvey("x", id, [1])).message).toBe(messages.hr.listening.survey.done);
});

it("a thank-you needs a person; a question keeps its words out of the log", async () => {
  const fd = new FormData();
  fd.set("orgSlug", "x");
  fd.set("clientId", id);
  fd.set("words", "Secret words");
  expect((await sendThanks({}, fd)).message).toBe(messages.hr.listening.thanks.choosePerson);
  h.answer = { data: null, error: { code: "XX000", message: "Secret words" } };
  await askHr({}, fd);
  expect(h.calls).toHaveLength(1);
  expect(JSON.stringify(h.logged)).not.toContain("Secret");
});
