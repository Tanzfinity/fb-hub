import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

/**
 * Staff document actions with the workspace, translations and Supabase client faked. They prove
 * the server-side gates (module, permission, folder, input); the database suite proves the rest.
 */
const state = vi.hoisted(() => ({
  permissions: new Set<string>(["hr.view"]),
  modules: new Set<string>(["hr_pay"]),
  rpc: vi.fn(),
  sign: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("redirect"), { digest: `NEXT_REDIRECT;${url}` });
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
    can: (ws: { permissions: Set<string> }, p: string) => ws.permissions.has(p),
    requirePermission: (ws: { permissions: Set<string> }, p: string) => {
      if (!ws.permissions.has(p)) throw new ForbiddenError(p as never);
    },
  };
});
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: state.rpc,
    storage: { from: () => ({ createSignedUrl: state.sign, remove: state.remove }) },
  }),
}));

const { addStaffDocument, openStaffDocument, removeStaffDocument } = await import("./actions");

const PERSON = "11111111-1111-4111-8111-111111111111";
const DOC = "22222222-2222-4222-8222-222222222222";
const FILE = "33333333-3333-4333-8333-333333333333";
const m = messages.hr.documents;

function form(values: Record<string, string>) {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}
const good = {
  membershipId: PERSON,
  kind: "right_to_work",
  title: "Passport check",
  path: `org-1/${PERSON}/${FILE}.pdf`,
  checkAgainOn: "",
  checkedOn: "2026-01-05",
  checkMethod: "online",
  checkedBy: DOC,
};

beforeEach(() => {
  state.permissions = new Set(["hr.view"]);
  state.modules = new Set(["hr_pay"]);
  state.rpc.mockReset().mockResolvedValue({ data: null, error: null });
  state.sign
    .mockReset()
    .mockResolvedValue({ data: { signedUrl: "https://x/signed" }, error: null });
  state.remove.mockReset().mockResolvedValue({ error: null });
});

describe("addStaffDocument", () => {
  it("records the uploaded file through hr_add_document", async () => {
    const r = await addStaffDocument({}, form({ ...good, checkAgainOn: "2027-03-01" }));
    expect(r.status).toBe("success");
    expect(r.message).toBe(m.added);
    expect(state.rpc).toHaveBeenCalledWith("hr_add_document", {
      p_membership: PERSON,
      p_kind: "right_to_work",
      p_title: "Passport check",
      p_path: good.path,
      p_check_again_on: "2027-03-01",
      p_checked_on: "2026-01-05",
      p_check_method: "online",
      p_checked_by: DOC,
    });
  });

  it.each([
    ["the date", { checkedOn: "" }, m.errors.check],
    ["the method", { checkMethod: "phone" }, m.errors.check],
    ["who checked", { checkedBy: "" }, m.errors.check],
    ["a date that has come", { checkedOn: "2999-01-01" }, m.errors.checkFuture],
  ])("a right-to-work document needs %s", async (_, over, message) => {
    const r = await addStaffDocument({}, form({ ...good, ...over }));
    expect(r).toMatchObject({ status: "error", message });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("a contract is sent without a check", async () => {
    const r = await addStaffDocument({}, form({ ...good, kind: "contract" }));
    expect(r.status).toBe("success");
    expect(Object.keys(state.rpc.mock.calls[0][1])).not.toContain("p_checked_on");
  });

  it("refuses a file outside the person's folder", async () => {
    const r = await addStaffDocument({}, form({ ...good, path: `org-2/${PERSON}/${FILE}.pdf` }));
    expect(r.status).toBe("error");
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("refuses a document type that is not offered (no sick notes)", async () => {
    const r = await addStaffDocument({}, form({ ...good, kind: "sick_note" }));
    expect(r.status).toBe("error");
    expect(r.message).toBe(m.errors.details);
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("needs hr.view and the HR & Pay module", async () => {
    state.permissions = new Set();
    expect((await addStaffDocument({}, form(good))).status).toBe("error");
    state.permissions = new Set(["hr.view"]);
    state.modules = new Set();
    expect((await addStaffDocument({}, form(good))).status).toBe("error");
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe("openStaffDocument", () => {
  it("returns a one-minute download link for the path the database allows", async () => {
    state.permissions = new Set(); // the person themselves: the database decides
    state.rpc.mockResolvedValue({ data: good.path, error: null });
    const r = await openStaffDocument({}, form({ documentId: DOC }));
    expect(r.status).toBe("success");
    expect(r.value).toBe("https://x/signed");
    expect(state.rpc).toHaveBeenCalledWith("hr_open_document", { p_document: DOC });
    expect(state.sign).toHaveBeenCalledWith(good.path, 60, { download: true });
  });

  it("does not sign a path from another business", async () => {
    state.rpc.mockResolvedValue({ data: `org-2/${PERSON}/${FILE}.pdf`, error: null });
    const r = await openStaffDocument({}, form({ documentId: DOC }));
    expect(r.status).toBe("error");
    expect(state.sign).not.toHaveBeenCalled();
  });
});

describe("removeStaffDocument", () => {
  it("removes the record, then the file", async () => {
    state.rpc.mockResolvedValue({ data: good.path, error: null });
    const r = await removeStaffDocument({}, form({ documentId: DOC }));
    expect(r.status).toBe("success");
    expect(r.message).toBe(m.removed);
    expect(state.rpc).toHaveBeenCalledWith("hr_remove_document", { p_document: DOC });
    expect(state.remove).toHaveBeenCalledWith([good.path]);
  });

  it("needs hr.view", async () => {
    state.permissions = new Set();
    expect((await removeStaffDocument({}, form({ documentId: DOC }))).status).toBe("error");
    expect(state.rpc).not.toHaveBeenCalled();
  });
});
