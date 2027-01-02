import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

/** Letters, the union statement, HR settings and the policy pack: the gates and fields of their server actions. The SQL suites prove the rest. */
const state = vi.hoisted(() => ({
  permissions: new Set<string>(),
  modules: new Set<string>(),
  rpc: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error(url), { digest: `NEXT_REDIRECT;${url}` });
  },
  notFound: () => {
    throw Object.assign(new Error("not found"), { digest: "NEXT_NOT_FOUND" });
  },
}));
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
      enabledModules: state.modules,
    }),
    requirePermission: (ws: { permissions: Set<string> }, p: string) => {
      if (!ws.permissions.has(p)) throw new ForbiddenError(p as never);
    },
  };
});
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: state.rpc }) }));

const letters = await import("./letters/actions");
const union = await import("./statements/actions");
const setup = await import("./setup/actions");
const { addPolicyPack } = await import("./policy-pack/actions");

const ID = "11111111-1111-4111-8111-111111111111";
const PRINT = "a".repeat(64);
const form = (values: Record<string, string | string[]>) => {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  for (const [k, v] of Object.entries(values)) for (const x of [v].flat()) fd.append(k, x);
  return fd;
};
beforeEach(() => {
  state.permissions = new Set(["hr.view", "sops.edit"]);
  state.modules = new Set(["hr_pay", "sop_library"]);
  state.rpc.mockReset().mockResolvedValue({ data: null, error: null });
});

const draft = { letterId: "", membershipId: ID, kind: "offer", seen: "", replaces: "" };

describe("who may", () => {
  it.each([
    ["save a letter", () => letters.saveLetter({}, form({ ...draft, title: "x", employer: "y" }))],
    ["send", () => letters.sendLetter({}, form({ letterId: ID, fingerprint: PRINT }))],
    ["take back", () => letters.takeBackLetter({}, form({ letterId: ID }))],
    ["delete a draft", () => letters.deleteDraft({}, form({ letterId: ID }))],
    ["save a template", () => letters.saveLetterTemplate({}, form({ letterId: ID, name: "Chef" }))],
    ["give the statement", () => union.giveStatement({}, form({ person: ID, how: "app" }))],
    ["change keeping times", () => setup.saveKeepingTimes({}, form({ seen: "0" }))],
    ["change who reads reports", () => setup.saveSafeToSpeak({}, form({ seen: "0" }))],
    ["keep records", () => setup.holdRecords({}, form({ person: ID, reason: "claim" }))],
    ["add the policies", () => addPolicyPack({}, form({}))],
  ])("%s: nobody without the permission, nobody with the module off", async (_, act) => {
    state.permissions = new Set();
    expect((await act()).status).toBe("error");
    state.permissions = new Set(["hr.view", "sops.edit"]);
    state.modules = new Set();
    expect((await act()).status).toBe("error");
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("the person's own side needs no permission, only the module", async () => {
    state.permissions = new Set();
    const f = { letterId: ID, fingerprint: PRINT, name: "Ben Asher", agree: "on" };
    expect((await letters.signLetter({}, form(f))).status).toBe("success");
    expect((await letters.refuseLetter({}, form({ letterId: ID }))).status).toBe("success");
    const say = form({ letterId: ID, text: "When do I start?" });
    expect((await letters.sayAboutLetter({}, say)).status).toBe("success");
    expect(state.rpc.mock.calls.map((c) => c[0])).toEqual([
      "hr_sign_letter",
      "hr_refuse_letter",
      "hr_letter_say",
    ]);
  });
});

describe("letters", () => {
  it("saving goes to the letter, with only the items this kind has", async () => {
    state.rpc.mockResolvedValue({ data: ID, error: null });
    await expect(
      letters.saveLetter(
        {},
        form({
          ...draft,
          title: "Offer",
          employer: "X",
          item_pay: "£13 an hour",
          item_probation: "no",
        }),
      ),
    ).rejects.toThrow(`/app/acme/staff/documents/letters/${ID}`);
    const sent = state.rpc.mock.calls[0][1];
    expect(sent).toMatchObject({ p_id: null, p_membership: ID, p_kind: "offer", p_seen: null });
    expect(JSON.stringify(sent.p_content)).toContain("£13 an hour");
    expect(JSON.stringify(sent.p_content)).not.toContain("probation");
  });
  it("sending says when the union statement could not go with it", async () => {
    state.rpc.mockResolvedValue({ data: { statement: "not_ready" }, error: null });
    const r = await letters.sendLetter({}, form({ letterId: ID, fingerprint: PRINT }));
    expect(r.status).toBe("success");
    expect(r.warning).toBe(messages.hr.letters.statementNotReady);
  });
  it("signing needs the name and the tick", async () => {
    const f = { letterId: ID, fingerprint: PRINT, name: "Ben Asher" };
    expect((await letters.signLetter({}, form(f))).message).toBe(messages.hr.letters.errors.sign);
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("a template leaves out the first day, earlier job and pay", async () => {
    const items = ["first_day", "earlier_job", "pay", "holiday"].map((key) => ({
      key,
      label: key,
      value: `secret ${key}`,
    }));
    state.rpc.mockResolvedValueOnce({
      data: { kind: "contract", content: { title: "C", employer: "X", items, sections: [] } },
      error: null,
    });
    await letters.saveLetterTemplate({}, form({ letterId: ID, name: "Chef" }));
    const saved = JSON.stringify(state.rpc.mock.calls[1]);
    expect(saved).toContain("secret holiday");
    expect(saved).not.toMatch(/secret (first_day|earlier_job|pay)/);
  });
});

describe("the union statement", () => {
  it("in the app has no date of its own; on paper it does", async () => {
    await union.giveStatement({}, form({ person: [ID], how: "app", on: "2027-01-02" }));
    await union.giveStatement({}, form({ person: [ID], how: "paper", on: "2027-01-02" }));
    expect(state.rpc.mock.calls.map((c) => c[1].p_on)).toEqual([null, "2027-01-02"]);
  });
  it("Yes without a union is asked again; No sends none", async () => {
    const d = { seen: "0", employer: "Example Inns", changedOn: "", access: "no" };
    const yes = await union.saveUnionDetails({}, form({ ...d, recognised: "yes", union_name: "" }));
    expect(yes.message).toBe(messages.hr.union.errors.noUnion);
    await union.saveUnionDetails({}, form({ ...d, recognised: "no", union_name: "Left over" }));
    expect(state.rpc).toHaveBeenCalledTimes(1);
    expect(state.rpc.mock.calls[0][1]).toMatchObject({ p_unions: [], p_access: [] });
  });
});

describe("HR settings", () => {
  const f = { seen: "3", months_right_to_work: "24", now_right_to_work: "36" };
  const same = Object.fromEntries(
    ["contracts", "accidents", "cases", "changes", "surveys", "questions", "applicants"].flatMap(
      (k) => [
        [`months_${k}`, "72"],
        [`now_${k}`, "72"],
      ],
    ),
  );
  it("a shorter time has to be understood first", async () => {
    const r = await setup.saveKeepingTimes({}, form({ ...f, ...same }));
    expect(r.message).toBe(messages.hr.setup.errors.shorter);
    expect(state.rpc).not.toHaveBeenCalled();
    await setup.saveKeepingTimes({}, form({ ...f, ...same, understood: "on" }));
    expect(state.rpc).toHaveBeenCalledWith("hr_save_setup", {
      p_org: "org-1",
      p_seen: 3,
      p_payload: {
        retention: {
          right_to_work: 24,
          contracts: 72,
          accidents: 72,
          cases: 72,
          changes: 72,
          surveys: 72,
          questions: 72,
          applicants: 72,
        },
      },
    });
  });

  it("an approval is only switched on by saving; off is asked for by its name", async () => {
    const hiring = { seen: "2", dpiaApplicants: "" };
    await setup.saveHiring({}, form(hiring));
    expect(state.rpc.mock.lastCall?.[1].p_payload).not.toHaveProperty("vacancy_approval");
    await setup.saveHiring({}, form({ ...hiring, approval: "on" }));
    expect(state.rpc.mock.lastCall?.[1].p_payload).toMatchObject({ vacancy_approval: true });
    await setup.askSecondOff({}, form({ what: "vacancy_approval" }));
    expect(state.rpc).toHaveBeenLastCalledWith("hr_ask_second_off", {
      p_org: "org-1",
      p_alone: false,
      p_what: "vacancy_approval",
    });
    const calls = state.rpc.mock.calls.length;
    await setup.askSecondOff({}, form({ what: "job_page" }));
    expect(state.rpc.mock.calls.length).toBe(calls);
    const id = "11111111-1111-4111-8111-111111111111";
    const done = await setup.answerSecondOff(
      {},
      form({ what: "vacancy_approval", id, answer: "confirm" }),
    );
    expect(done.message).toBe(messages.hr.setup.hiring.offDone);
  });

  it("Safe to speak sends every choice, a cleared one too", async () => {
    await setup.saveSafeToSpeak(
      {},
      form({
        seen: "2",
        outsideName: "",
        outsidePhone: "",
        dpiaCases: "2026-12-20",
        dpiaAccidents: "",
        cases: "on",
      }),
    );
    expect(state.rpc).toHaveBeenCalledWith("hr_save_setup", {
      p_org: "org-1",
      p_seen: 2,
      p_payload: {
        report_readers: [],
        outside_name: "",
        outside_phone: "",
        reports_without_name: false,
        dpia: { cases: "2026-12-20", accidents: "" },
        parts: { cases: true, accidents: false },
      },
    });
  });
});
