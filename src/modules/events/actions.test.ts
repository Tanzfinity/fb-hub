import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

/**
 * Action-level tests: the real runAction and actions, with the workspace, translations and the
 * Supabase client faked. They prove the server-side gates and messages, not the database.
 */
const state = vi.hoisted(() => ({
  permissions: new Set<string>(),
  modules: new Set<string>(["events"]),
  rpc: vi.fn(),
  from: vi.fn(),
  sign: vi.fn(),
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
    from: state.from,
    storage: { from: () => ({ createSignedUrl: state.sign }) },
  }),
}));

const {
  addMenu,
  applyTemplate,
  duplicateTemplate,
  menuLink,
  saveEvent,
  saveFieldValues,
  saveSheet,
  withdrawMenu,
} = await import("./actions");

const EVENT = "11111111-1111-4111-8111-111111111111";
const TEMPLATE = "22222222-2222-4222-8222-222222222222";
const FIELD = "33333333-3333-4333-8333-333333333333";
const MENU = "44444444-4444-4444-8444-444444444444";
const m = messages.events;
const common = messages.actions;

function form(values: Record<string, string>) {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

/** A query builder whose final maybeSingle() resolves to `row`. */
function selectReturning(row: unknown) {
  const q = {
    select: () => q,
    eq: () => q,
    maybeSingle: async () => ({ data: row, error: null }),
  };
  return q;
}

beforeEach(() => {
  state.permissions = new Set();
  state.modules = new Set(["events"]);
  state.rpc.mockReset();
  state.from.mockReset();
  state.sign.mockReset();
});

describe("saveEvent", () => {
  const booking = {
    locationId: "55555555-5555-4555-8555-555555555555",
    title: "Smith wedding",
    eventType: "wedding",
    startsAt: "2026-12-19T13:30",
    endsAt: "2026-12-19T22:00",
    guests: "80",
  };

  it("refuses a price above the database's limit in words, before saving anything", async () => {
    state.permissions = new Set(["events.manage"]);
    for (const over of [
      ["quoted", "1000000.01"],
      ["deposit", "99999999"],
    ] as const) {
      const result = await saveEvent({}, form({ ...booking, [over[0]]: over[1] }));
      expect(result).toMatchObject({
        status: "error",
        message: "The highest amount you can enter is £1,000,000.00.",
      });
    }
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("refuses unreadable answers with their own message, before saving anything", async () => {
    state.permissions = new Set(["events.manage"]);
    const result = await saveEvent({}, form({ ...booking, answers: "{not json" }));
    expect(result).toMatchObject({ status: "error", message: m.errors.answers });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("refuses an answer over 500 characters the same way", async () => {
    state.permissions = new Set(["events.manage"]);
    const answers = JSON.stringify({ [FIELD]: "x".repeat(501) });
    const result = await saveEvent({}, form({ ...booking, answers, answersInitial: "{}" }));
    expect(result).toMatchObject({ status: "error", message: m.errors.answers });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("needs events.manage", async () => {
    state.permissions = new Set(["events.sheets", "events.menu"]);
    const result = await saveEvent({}, form(booking));
    expect(result).toMatchObject({ status: "error", message: common.forbidden });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("says when the details on the page were saved, for an existing booking only", async () => {
    state.permissions = new Set(["events.manage"]);
    state.rpc.mockResolvedValue({ data: EVENT, error: null });
    const seen = "2026-12-25T10:00:00.123456+00:00";
    await expect(saveEvent({}, form({ ...booking, eventId: EVENT, seen }))).rejects.toThrow();
    expect(state.rpc.mock.calls[0][1].p_details.seen).toBe(seen);
    // no details saved yet, or a page without the field: null, so the database compares it
    await expect(saveEvent({}, form({ ...booking, eventId: EVENT }))).rejects.toThrow();
    expect(state.rpc.mock.calls[1][1].p_details.seen).toBeNull();
    await expect(saveEvent({}, form(booking))).rejects.toThrow();
    expect(state.rpc.mock.calls[2][1].p_details).not.toHaveProperty("seen");
  });

  it("names both failures when the answers and the template do not save", async () => {
    state.permissions = new Set(["events.manage"]);
    state.rpc.mockImplementation(async (fn: string) =>
      fn === "ev_save_event"
        ? { data: EVENT, error: null }
        : { data: null, error: { code: "XX000", message: "boom" } },
    );
    const answers = JSON.stringify({ [FIELD]: "Lemon" });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(
      saveEvent({}, form({ ...booking, templateId: TEMPLATE, answers, answersInitial: "{}" })),
    ).rejects.toMatchObject({
      digest: `NEXT_REDIRECT;/app/acme/events/${EVENT}?saved=1&warning=answersAndTemplateFailed`,
    });
    error.mockRestore();
  });
});

describe("saveSheet", () => {
  it("sends the lines the page was opened with, and refuses a page that does not", async () => {
    state.permissions = new Set(["events.sheets"]);
    state.rpc.mockResolvedValue({ data: null, error: null });
    const sheet = { eventId: EVENT, lines: "[]", dietary: "[]" };
    const linesSeen = { [FIELD]: ["food", null, "Pudding", null, "No nuts", null] };
    const seen = JSON.stringify([FIELD]);
    await saveSheet({}, form({ ...sheet, seen, linesSeen: JSON.stringify(linesSeen) }));
    expect(state.rpc.mock.calls[0][1].p_seen).toEqual([FIELD]);
    expect(state.rpc.mock.calls[0][1].p_lines_seen).toEqual(linesSeen);
    state.rpc.mockClear();
    expect(await saveSheet({}, form(sheet))).toMatchObject({ status: "error" });
    // Which lines, but not what they said: a colleague's change could be written over.
    expect(await saveSheet({}, form({ ...sheet, seen }))).toMatchObject({ status: "error" });
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe("saveFieldValues", () => {
  it("refuses unreadable answers with their own message", async () => {
    state.permissions = new Set(["events.sheets"]);
    const result = await saveFieldValues({}, form({ eventId: EVENT, answers: "[1,2" }));
    expect(result).toMatchObject({ status: "error", message: m.errors.answers });
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("needs events.manage or events.sheets", async () => {
    state.permissions = new Set(["events.view", "events.menu"]);
    const result = await saveFieldValues({}, form({ eventId: EVENT, answers: "{}" }));
    expect(result).toMatchObject({ status: "error", message: common.forbidden });
  });
});

describe("templates", () => {
  it("applyTemplate words an unknown or archived template helpfully", async () => {
    state.permissions = new Set(["events.sheets"]);
    state.rpc.mockResolvedValue({
      data: null,
      error: { code: "P0001", message: "Unknown template." },
    });
    const result = await applyTemplate({}, form({ eventId: EVENT, templateId: TEMPLATE }));
    expect(result).toMatchObject({ status: "error", message: m.errors.templateGone });
  });

  it("duplicateTemplate says a copy already exists, naming it", async () => {
    state.permissions = new Set(["events.manage"]);
    state.from.mockReturnValue(
      selectReturning({ name: "Wedding", event_type: null, field_values: {}, lines: [] }),
    );
    state.rpc.mockResolvedValue({
      data: null,
      error: { code: "P0001", message: "There is already a template with this name." },
    });
    const result = await duplicateTemplate({}, form({ templateId: TEMPLATE }));
    expect(result.status).toBe("error");
    expect(result.message).toContain("Wedding (copy)");
    expect(result.message).toContain("before making another copy");
  });
});

describe("menus", () => {
  it("addMenu and withdrawMenu need events.manage or events.menu", async () => {
    state.permissions = new Set(["events.view", "events.sheets"]);
    const added = await addMenu({ orgSlug: "acme", eventId: EVENT, filePath: "x", fileName: "a" });
    const withdrawn = await withdrawMenu({ orgSlug: "acme", menuId: MENU });
    expect(added).toMatchObject({ status: "error", message: common.forbidden });
    expect(withdrawn).toMatchObject({ status: "error", message: common.forbidden });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("addMenu refuses when the Events module is off", async () => {
    state.permissions = new Set(["events.menu"]);
    state.modules = new Set();
    const result = await addMenu({ orgSlug: "acme", eventId: EVENT, filePath: "x", fileName: "a" });
    expect(result).toMatchObject({ status: "error", message: common.moduleOff });
  });

  it("menuLink signs only the row's own path, for 300 seconds", async () => {
    state.from.mockReturnValue(selectReturning({ file_path: "org-1/e/u/f.pdf" }));
    state.sign.mockResolvedValue({ data: { signedUrl: "https://signed" }, error: null });
    const result = await menuLink({ orgSlug: "acme", menuId: MENU });
    expect(result).toMatchObject({ status: "success", data: { url: "https://signed" } });
    expect(state.sign).toHaveBeenCalledWith("org-1/e/u/f.pdf", 300);
  });

  it("menuLink gives nothing for a version the person may not see", async () => {
    state.from.mockReturnValue(selectReturning(null));
    const result = await menuLink({ orgSlug: "acme", menuId: MENU });
    expect(result).toMatchObject({ status: "error", message: m.menu.unavailable });
    expect(state.sign).not.toHaveBeenCalled();
  });

  it("menuLink refuses an id that is not a uuid without reading", async () => {
    const result = await menuLink({ orgSlug: "acme", menuId: "../../etc" });
    expect(result).toMatchObject({ status: "error", message: common.invalid });
    expect(state.from).not.toHaveBeenCalled();
  });
});
