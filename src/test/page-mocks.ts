import { createFormatter, createTranslator } from "next-intl";
import { vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { drawn } from "./drawn";

/** What a table or function answers: its rows (one row for a single read), or a failure. */
type Answer = unknown[] | { error: { code: string } };

/**
 * Everything a signed-in page needs to be drawn in a test with the real page code: import this
 * before the page, set `page.tables` (one answer per table or function) and call `view()`.
 */
export const page: {
  tables: Record<string, Answer>;
  /** null: every permission or module. */
  perms: string[] | null;
  modules: string[] | null;
  aal: "aal1" | "aal2";
  /** True for someone placed at no property. */
  nowhere?: boolean;
  /** The database functions called, with what they were given. */
  calls: [string, unknown][];
} = { tables: {}, perms: null, modules: null, aal: "aal1", calls: [] };

function translator(n?: string) {
  return createTranslator({ locale: "en-GB", messages, namespace: n as "app" });
}
vi.mock("server-only", () => ({}));
vi.mock("next-intl", async (orig) => ({
  ...(await orig<object>()),
  useTranslations: (n: string) => translator(n),
  useLocale: () => "en-GB",
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (n: string) => translator(n),
  getFormatter: async () => createFormatter({ locale: "en-GB", timeZone: "Europe/London" }),
}));
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<object>()),
  useRouter: () => ({ refresh() {}, push() {}, prefetch() {}, replace() {} }),
  usePathname: () => "/app/x/test",
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
// Asks the auth server which factors the person has: a page test only needs to see that it is there.
vi.mock("@/components/mfa/mfa-required", () => ({ MfaRequired: () => "[TWO-STEP SIGN-IN]" }));
vi.mock("@/lib/supabase/server", async () => {
  const read = (name: string) => {
    let single = false;
    // As Supabase answers: one page of at most 1,000 rows, and no word about the rest.
    let range = [0, 999] as [number, number];
    const q: unknown = new Proxy(
      {},
      {
        get: (_target, method) => {
          if (method !== "then")
            return (...args: unknown[]) => {
              if (method === "range") range = args as [number, number];
              if (method === "maybeSingle" || method === "single") single = true;
              return q;
            };
          return (done: (r: unknown) => unknown, fail: (e: unknown) => unknown) => {
            const answer = page.tables[name] ?? [];
            const all = Array.isArray(answer) ? answer : null;
            const rows = all?.slice(range[0], range[1] + 1) ?? null;
            return Promise.resolve({
              data: rows && single ? (rows[0] ?? null) : rows,
              count: all?.length ?? null,
              error: Array.isArray(answer) ? null : answer.error,
            }).then(done, fail);
          };
        },
      },
    );
    return q;
  };
  const storage = {
    from: () => ({
      createSignedUrls: async () => ({ data: [], error: null }),
      createSignedUrl: async () => ({ data: null, error: { message: "failed" } }),
    }),
  };
  return {
    createClient: async () => ({
      from: read,
      rpc: (name: string, args: unknown) => (page.calls.push([name, args]), read(name)),
      storage,
    }),
  };
});
vi.mock("@/core/properties", async (orig) => {
  const current = { id: ID(1), name: "Oakmere House" };
  return {
    ...(await orig<object>()),
    getCurrentProperty: async () =>
      page.nowhere ? { current: null, properties: [] } : { current, properties: [current] },
    getPropertyScope: async () => ({
      mode: "one",
      current,
      properties: [current],
      locationIds: [current.id],
    }),
  };
});
vi.mock("@/core/property-limits", async (orig) => ({
  ...(await orig<object>()),
  // Works across the whole business: nothing is limited to a department.
  propertyLimits: async () => ({
    failed: false,
    limited: new Map(),
    locations: [],
    wholeBusiness: true,
    covers: () => true,
  }),
}));
vi.mock("@/core/tenancy", async (orig) => {
  const { MODULE_KEYS } = await import("@/core/modules");
  const { PERMISSIONS } = await import("@/core/permissions");
  return {
    ...(await orig<object>()),
    getWorkspace: async () => ({
      user: { id: ID(90), email: "a@b.c", fullName: "Priya Shah", aal: page.aal },
      organisation: { id: ID(99), slug: "x", name: "Oakmere", created_at: "2026-01-01T00:00:00Z" },
      role: { id: ID(98), name: "Owner" },
      membershipId: ID(91),
      permissions: new Set(page.perms ?? PERMISSIONS),
      enabledModules: new Set(page.modules ?? MODULE_KEYS),
      departmentIds: new Set(),
      assignedLocationIds: new Set([ID(1)]),
      wholePropertyLocationIds: new Set([ID(1)]),
      unreadCount: 0,
    }),
  };
});

/** A valid uuid for the nth thing. */
export function ID(n: number) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

/** The page at this address, as HTML. */
export async function view(
  Page: (props: never) => Promise<React.ReactNode>,
  params: Record<string, string> = {},
  searchParams: Record<string, string> = {},
) {
  return drawn(
    await Page({
      params: Promise.resolve({ orgSlug: "x", ...params }),
      searchParams: Promise.resolve(searchParams),
    } as never),
  );
}
