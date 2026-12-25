import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

/** Someone with an authenticator app must enter its code before anything but /verify and sign-out. */
const s = vi.hoisted(() => ({
  claims: null as null | Record<string, unknown>,
  answers: {} as Record<string, { data: unknown; error: null | { code: string } }>,
  called: [] as string[],
  asked: null as string | null,
}));

vi.mock("server-only", () => ({}));
vi.mock("react", async (orig) => ({
  ...(await orig<typeof import("react")>()),
  cache: (f: unknown) => f,
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(s.asked ? { "x-requested-path": s.asked } : {}),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () => ({ data: s.claims ? { claims: s.claims } : null, error: null }),
    },
    rpc: async (name: string) => {
      s.called.push(name);
      return s.answers[name] ?? { data: null, error: null };
    },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { full_name: "Zoë" } }) }) }),
    }),
  }),
}));

const { requireUser, requireSession, isTwoStepPending } = await import("./auth");
const { getWorkspace } = await import("./tenancy");
const { savePushSubscription } = await import("./push-actions");
const { requireAdmin } = await import("@/app/admin/guard");
const { acceptInvitation } = await import("@/app/invite/[token]/actions");

const person = (more: object = {}) => ({
  sub: "u1",
  email: "a@example.test",
  aal: "aal1",
  ...more,
});
const pending = () => (s.answers.my_two_step_pending = { data: true, error: null });

beforeEach(() => {
  s.claims = person();
  s.answers = {};
  s.called = [];
  s.asked = null;
});

describe("pages outside a workspace, and their actions", () => {
  it("send someone who still owes the code to /verify, and back afterwards", async () => {
    pending();
    await expect(requireUser("/account/security?next=/app")).rejects.toThrow(
      "NEXT_REDIRECT /verify?next=%2Faccount%2Fsecurity%3Fnext%3D%2Fapp",
    );
    await expect(requireUser()).rejects.toThrow("NEXT_REDIRECT /verify?next=%2Fapp");
  });

  it("let everyone else through, and ask nothing when the session already passed the code", async () => {
    s.answers.my_two_step_pending = { data: false, error: null };
    expect((await requireUser("/app")).fullName).toBe("Zoë");
    s.called = [];
    s.claims = person({ aal: "aal2" });
    await requireUser("/app");
    s.claims = person({ is_anonymous: true });
    await requireUser("/app");
    expect(s.called).toEqual([]);
  });

  it("work as before on a database without the check, and never let a failed check through", async () => {
    s.answers.my_two_step_pending = { data: null, error: { code: "PGRST202" } };
    expect(await isTwoStepPending()).toBe(false);
    s.answers.my_two_step_pending = { data: null, error: { code: "57014" } };
    await expect(requireUser("/admin")).rejects.toThrow(/two-step/i);
  });

  it("leave /verify itself open, so there is no loop", async () => {
    pending();
    expect((await requireSession("/verify")).id).toBe("u1");
    expect(s.called).toEqual([]);
  });
});

describe("a workspace", () => {
  const ctx = (two_step_pending?: boolean) => ({
    organisation: { id: "o1", slug: "oakmere", name: "Oakmere" },
    membership_id: "m1",
    role: { id: "r1", key: "owner", name: "Owner" },
    permissions: [],
    modules: [],
    profile: null,
    organisations: [],
    unread: 0,
    assigned_location_ids: [],
    ...(two_step_pending === undefined ? {} : { two_step_pending }),
  });

  it("sends them to /verify with the page they asked for, without an extra call", async () => {
    s.answers.workspace_context = { data: ctx(true), error: null };
    s.asked = "/app/oakmere/rota?week=1";
    await expect(getWorkspace("oakmere")).rejects.toThrow(
      "NEXT_REDIRECT /verify?next=%2Fapp%2Foakmere%2Frota%3Fweek%3D1",
    );
    s.asked = "//evil.test";
    await expect(getWorkspace("oakmere")).rejects.toThrow(/next=%2Fapp%2Foakmere$/);
    expect(s.called).toEqual(["workspace_context", "workspace_context"]);
  });

  it("opens for everyone else, also on a database without the check", async () => {
    for (const answer of [false, undefined]) {
      s.answers.workspace_context = { data: ctx(answer), error: null };
      expect((await getWorkspace("oakmere")).organisation.slug).toBe("oakmere");
    }
  });
});

describe("actions with no page guard of their own", () => {
  it("do nothing while the code is owed", async () => {
    pending();
    const device = {
      endpoint: "https://fcm.googleapis.com/fcm/send/x",
      keys: { p256dh: "a".repeat(40), auth: "b".repeat(20) },
    };
    expect((await savePushSubscription(device)).ok).toBe(false);
    const fd = new FormData();
    fd.set("token", "t".repeat(40));
    await expect(acceptInvitation({ status: "idle" } as never, fd)).rejects.toThrow(
      `NEXT_REDIRECT /verify?next=%2Finvite%2F${"t".repeat(40)}`,
    );
    expect(s.called).not.toContain("save_push_subscription");
    expect(s.called).not.toContain("accept_invitation");
  });

  it("register a device only with a browser's own push service", async () => {
    const at = (endpoint: string) =>
      savePushSubscription({ endpoint, keys: { p256dh: "a".repeat(40), auth: "b".repeat(20) } });
    expect(await at("https://evil.test/x")).toMatchObject({ ok: false });
    expect(s.called).not.toContain("save_push_subscription");
    expect(await at("https://fcm.googleapis.com/fcm/send/x")).toEqual({ ok: true });
  });
});

describe("the Console", () => {
  it("lets in an admin with no app, on old and new databases", async () => {
    s.answers.am_platform_admin = { data: true, error: null };
    await expect(requireAdmin()).resolves.toBeTruthy();
  });

  it("asks for the set-up once two-step sign-in is compulsory", async () => {
    s.answers.am_platform_admin = { data: false, error: null };
    s.answers.console_two_step = { data: "required", error: null };
    await expect(requireAdmin()).rejects.toThrow("NEXT_REDIRECT /account/security?next=%2Fadmin");
  });

  it("is not found for everyone else", async () => {
    s.answers.am_platform_admin = { data: false, error: null };
    await expect(requireAdmin()).rejects.toThrow("NEXT_NOT_FOUND");
    s.answers.console_two_step = { data: null, error: { code: "PGRST202" } };
    await expect(requireAdmin()).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
