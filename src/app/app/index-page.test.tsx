// /app goes on to the person's own business, with the few notices that it knows.
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock("@/core/auth", () => ({ requireUser: async () => {} }));
vi.mock("@/core/tenancy", () => ({
  listMyOrganisations: async () => [{ slug: "oak" }],
  myEndedDemo: async () => null,
}));
const Page = (await import("./page")).default;
const go = (query: Record<string, string | string[]>) =>
  Page({ params: Promise.resolve({}), searchParams: Promise.resolve(query) } as never);

describe("/app", () => {
  it("keeps a notice that it knows and nothing else of the address", async () => {
    await expect(go({})).rejects.toThrow(/^redirect \/app\/oak$/);
    await expect(go({ notice: "accounts_unknown", code: "x" })).rejects.toThrow(
      /^redirect \/app\/oak\?notice=accounts_unknown$/,
    );
    for (const notice of ["//evil.example", ["accounts_unknown", "x"]])
      await expect(go({ notice })).rejects.toThrow(/^redirect \/app\/oak$/);
  });
});
