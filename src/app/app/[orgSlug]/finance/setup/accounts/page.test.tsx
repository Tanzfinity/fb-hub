// After choosing, the address may still name the sign-in: that is no reason for a warning.
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

const rpc = vi.hoisted(() => vi.fn());
const may = vi.hoisted(() => ({ cash: true }));
vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/tenancy", () => ({
  getWorkspace: async () => ({ organisation: { id: "o", slug: "oak" } }),
  can: (_: unknown, p: string) => p !== "finance.cash" || may.cash,
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
vi.mock("@/modules/finance/open", () => ({ financeGate: async () => null }));
vi.mock("@/components/app-shell/page-header", () => ({ PageHeader: () => null }));
vi.mock("@/components/app-shell/section-tabs", () => ({ FinanceTabs: () => null }));
vi.mock("@/modules/finance/components/setup-switch", () => ({ SetupSwitch: () => null }));
vi.mock("@/modules/finance/components/link-card", () => ({
  LinkCard: ({ sort }: { sort?: { company: string } }) => <p>card {sort?.company}</p>,
}));
vi.mock("@/modules/finance/components/link-forms", () => ({
  ChooseForm: () => <p>choose-form</p>,
  SwitchButton: () => null,
}));
const Page = (await import("./page")).default;

const START = "00000000-0000-4000-8000-00000000000d";
const LINKS = { off: null, may_manage: true, shared_demo: false, switched_on: null };
async function draw(found: object, query: Record<string, string> = { start: START }) {
  rpc.mockImplementation(async (name: string) =>
    name === "fin_links"
      ? { data: { ...LINKS, companies: [{ id: "c" }] }, error: null }
      : name === "fin_link_accounts"
        ? { data: [{ company: "c", accounts: [], there: [] }], error: null }
        : { data: null, error: null, ...found },
  );
  return renderToStaticMarkup(
    await Page({
      params: Promise.resolve({ orgSlug: "oak" }),
      searchParams: Promise.resolve(query),
    } as never),
  );
}
const over = messages.finance.links.problem.over;

describe("the address of a sign-in", () => {
  it("waits for a choice: asks", async () => {
    const page = await draw({ data: { company: "Oak", organisations: [] } });
    expect(page).toContain("choose-form");
    expect(page).not.toContain(over);
  });
  it("has led to a connection: neither asks nor warns", async () => {
    const page = await draw({ error: { code: "22023", hint: "fin_link_chosen" } });
    expect(page).toContain("card");
    expect(page).not.toContain("choose-form");
    expect(page).not.toContain(over);
  });
  it("is over, or another person's: says so", async () => {
    for (const error of [{ code: "22023", hint: "fin_link_over" }, { code: "42501" }])
      expect(await draw({ error })).toContain(over);
  });
});

describe("the accounts that could be in Xero too", () => {
  it("are asked about on the company's card, and only of who has the cash flow", async () => {
    expect(await draw({}, {})).toContain("card c");
    may.cash = false;
    rpc.mockClear();
    expect(await draw({}, {})).not.toContain("card c");
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(["fin_links"]);
    may.cash = true;
  });
});
