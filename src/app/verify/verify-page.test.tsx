import { beforeEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ aal: "aal1", asked: 0 }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
vi.mock("@/core/auth", () => ({ requireSession: async () => ({ id: "u1", aal: s.aal }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      mfa: {
        listFactors: async () => {
          s.asked++;
          return { data: { totp: [{ id: "f1", status: "verified" }] }, error: null };
        },
      },
    },
  }),
}));
vi.mock("@/components/mfa/verify-form", () => ({ VerifyForm: () => null }));
vi.mock("@/components/push/sign-out-form", () => ({ SignOutForm: () => null }));
const { default: VerifyPage } = await import("./page");
const open = (next?: string) =>
  VerifyPage({ searchParams: Promise.resolve({ next }), params: Promise.resolve({}) });

beforeEach(() => {
  s.aal = "aal1";
  s.asked = 0;
});

describe("/verify", () => {
  it("goes on when the code was already entered", async () => {
    s.aal = "aal2";
    await expect(open("/app/oak/rota")).rejects.toThrow("NEXT_REDIRECT /app/oak/rota");
    await expect(open("/app/oak/reports/export?x=1")).rejects.toThrow(/REDIRECT \/app\/oak$/);
    await expect(open("//evil.test")).rejects.toThrow(/REDIRECT \/app$/);
    expect(s.asked).toBe(0);
  });

  it("asks for the code otherwise", async () => {
    const nexts: unknown[] = [];
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk);
      const props = (node as { props?: { next?: unknown; children?: unknown } } | null)?.props;
      if (!props) return;
      if (props.next) nexts.push(props.next);
      walk(props.children);
    };
    walk(await open("/app/oak/reports/export?x=1"));
    expect(nexts).toEqual(["/app/oak"]);
  });
});
