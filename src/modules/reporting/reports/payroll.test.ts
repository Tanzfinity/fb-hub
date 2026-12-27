import { createTranslator } from "next-intl";
import { expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { buildPayroll } from "./payroll";

vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({
      locale: "en-GB",
      messages,
      namespace: namespace as never,
      onError: (e) => {
        throw e;
      },
    }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/modules/hr/payroll", async (original) => ({
  ...(await original<object>()),
  loadPayroll: async () => ({ rows: [], error: null }),
  loadPayrollChecks: async () => ({
    error: null,
    checks: [
      {
        key: "no_rate",
        severity: "block",
        membershipId: "m1",
        name: "Ada",
        detail: null,
        date: "2026-12-01",
      },
      {
        key: "no_timesheet",
        severity: "warn",
        membershipId: "m1",
        name: "Ada",
        detail: null,
        date: "2026-12-02",
      },
    ],
  }),
}));

it("writes the payroll checks out in words, not as codes", async () => {
  const file = await buildPayroll({
    ws: {
      enabledModules: new Set(),
      user: { fullName: "Pat Example", email: "pat@example.test" },
      organisation: { name: "Example", slug: "example" },
    },
    scope: { location: "all", locations: [], from: "2026-12-01", to: "2026-12-31" },
  } as never);
  const text = JSON.stringify(file);
  expect(text).toContain("no pay rate from 01/12/2026");
  expect(text).toContain("a shift on 02/12/2026 with no time and no leave");
});
