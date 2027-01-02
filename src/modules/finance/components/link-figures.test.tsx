import { createTranslator, NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import type { Workspace } from "@/core/tenancy";
import { londonToday } from "@/core/time";
import { addMonths, monthOf } from "../months";
import { hereOf } from "../link-compare";
import type { LinkReading, ReadAccount, ReadMonth, ReadPart } from "../link-read";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  usePathname: () => "/app/acme/finance/import",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("../link-figure-actions", () => ({ applyFigures: vi.fn(), readNow: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/tenancy", () => ({
  can: (ws: { permissions: Set<string> }, p: string) => ws.permissions.has(p),
}));
const { LinkFigures } = await import("./link-figures");
const { LinkMonths } = await import("./link-months");

const words = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      {node}
    </NextIntlClientProvider>,
  )
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");

const part = (over: Partial<ReadPart> = {}): ReadPart => ({
  location: "house",
  part: false,
  state: "new",
  accounts: 1,
  not_matched: 0,
  pence: -210_000,
  left_out: 0,
  left_out_pence: 0,
  now_source: null,
  now_pence: null,
  now_people: null,
  difference_pence: null,
  ...over,
});
const wages: ReadAccount = {
  location_id: "house",
  account_key: "w",
  name: "Wages",
  section: "expenses",
  amount_pence: -210_000,
  line: "wages",
  area: "shared",
};
const figures = (
  over: Partial<React.ComponentProps<typeof LinkFigures>> = {},
  place: Partial<React.ComponentProps<typeof LinkFigures>["places"][number]> = {},
) =>
  words(
    <LinkFigures
      orgSlug="acme"
      read="r"
      month="2026-11-01"
      seen="s"
      may="use"
      company="Oakmere Hotels Ltd"
      places={[
        {
          ...part(),
          name: "Oakmere House",
          here: hereOf([], part(), ["house"]),
          unlike: false,
          lines: [],
          ...place,
        },
      ]}
      first={null}
      own={-210_000}
      accounts={[wages]}
      closed={[]}
      running={false}
      minPeople={5}
      {...over}
    />,
  );

describe("one month on the page", () => {
  it("what is not there is Missing or Nothing entered, never £0.00", () => {
    const text = figures();
    expect(text).toContain("Missing");
    expect(text).toContain("Nothing entered");
    expect(text).not.toMatch(/£0(\.00)?\b/);
  });
  it("asks how many people the wages are for, and says what happens without a number", () => {
    expect(figures()).toContain("How many people are the wages for?");
    expect(figures({}, { now_people: 34 })).toContain("Wages are for 34 people");
  });
  it("with several companies says Not like for like and works out no difference", () => {
    const text = figures({}, { unlike: true });
    expect(text).toContain("Not like for like");
    expect(text).not.toContain("Only in Xero");
  });
  it("a month that can't be used has no button, no match and no people to change", () => {
    const text = figures({ may: null });
    expect(text).not.toContain("Use these figures");
    expect(text).not.toContain("Match the accounts");
    expect(text).not.toContain("How many people");
  });
  it("never promises that anything is right", () => {
    expect(JSON.stringify(messages.finance.links.figures)).not.toMatch(
      /\b(safe|guarantee\w*|correct figures|accurate)\b/i,
    );
  });
});

const link = (over: Partial<LinkReading> = {}): LinkReading => ({
  link: "l",
  company: "c",
  company_name: "Oakmere Hotels Ltd",
  provider: "xero",
  external_name: "Oakmere",
  status: "connected",
  use_figures: "ask",
  used: false,
  read_at: new Date(Date.now() - 3_600_000).toISOString(),
  reading: false,
  read_again_at: null,
  problem: null,
  blocked: null,
  off: null,
  split: null,
  all_at: null,
  all_at_name: null,
  ...over,
});
const month = (over: Partial<ReadMonth>): ReadMonth => ({
  read: "r",
  month: "2026-11-01",
  read_at: null,
  changed_at: null,
  seen: "s",
  own_pence: -210_000,
  problem: null,
  difference_pence: null,
  blocked: null,
  state: "waiting",
  parts: [part()],
  ...over,
});
const ws = {
  organisation: { slug: "acme" },
  permissions: new Set(["finance.manage"]),
} as unknown as Workspace;
const list = async (l: LinkReading, hidden = false) =>
  words(await LinkMonths({ ws, link: l, hidden }));

describe("the months of a company", () => {
  it("somebody who can't see pay learns when it was read, and no month, amount or count", async () => {
    const text = await list(link(), true);
    expect(text).toContain("only somebody who can see pay");
    expect(text).toContain("Last read from Xero");
    expect(text).not.toMatch(/£|2026 |not matched|New figures|Nothing has been read/);
    expect(text).toContain("At most once every 10 minutes and 10 times a day");
  });
  it("is out of date after three days, and asks for a new sign-in without offering to read", async () => {
    const old = { read_at: new Date(Date.now() - 73 * 3_600_000).toISOString() };
    expect(await list(link({ ...old, months: [] }))).toContain("Out of date");
    const text = await list(link({ status: "sign_in_again", months: [] }));
    expect(text).toContain("Sign in to Xero again");
    expect(text).not.toContain("Read now");
  });
  it("says which switch is off, and offers nothing that would be refused", async () => {
    for (const status of ["connected", "sign_in_again"] as const) {
      const text = await list(link({ off: "business", status, months: [] }));
      expect(text).toContain("switched off for your business");
      expect(text).not.toMatch(/Read now|Sign in to Xero again/);
    }
  });
  it("tells a month that was closed on the figures here from one that is different since", async () => {
    const at = (now_source: ReadPart["now_source"]) =>
      list(
        link({
          months: [month({ state: "locked", parts: [part({ state: "locked", now_source })] })],
        }),
      );
    expect(await at(null)).toContain("Closed without these accounts");
    expect(await at("link")).toContain("Closed, different");
  });
  it("does not ask to check a month that isn't over, and says why it can wait", async () => {
    const now = monthOf(londonToday());
    const text = await list(link({ months: [month({ month: now })] }));
    expect(text).toContain("This month isn’t over, so the accounts may still change");
    expect(text).not.toContain("To check");
    expect(await list(link({ months: [month({ month: addMonths(now, -1) })] }))).toContain(
      "To check",
    );
  });
  it("does not say that the last reading failed while a new one is running", async () => {
    const failed = await list(link({ problem: "failed" }));
    expect(failed).toContain("couldn’t be read to the end");
    const again = await list(link({ problem: "failed", reading: true }));
    expect(again).toContain("Xero is being read at the moment");
    expect(again).not.toContain("couldn’t be read to the end");
  });
  it("a spreadsheet that counts is named before it is replaced", async () => {
    const months = [month({ parts: [part({ state: "replaces", now_source: "file" })] })];
    expect(await list(link({ months }))).toContain("A spreadsheet counts for this month");
  });
  it("says how much of a month in use is left out, and when none of it is a whole amount", async () => {
    const at = (left_out_pence: number) =>
      list(
        link({
          months: [
            month({
              state: "left_out",
              parts: [part({ state: "left_out", left_out: 1, left_out_pence })],
            }),
          ],
        }),
      );
    const text = await at(-50_000);
    expect(text).toContain("In use, part left out");
    expect(text).toContain("£500.00 of it is left out");
    expect(await at(0)).toContain("Some accounts are left out");
  });
  it("a month that is blocked by itself says so, and one in use stays in use", async () => {
    const blocked = "The Lodge has costs of its own in this month.";
    expect(await list(link({ months: [month({ blocked })] }))).toContain("Can’t be used yet");
    // also where the whole connection is blocked
    expect(await list(link({ blocked, months: [month({ blocked })] }))).not.toContain("To check");
    expect(await list(link({ months: [month({ blocked, state: "same" })] }))).toContain(
      "These figures count",
    );
  });
  it("every state and every fault is a sentence, never a code", async () => {
    for (const problem of [
      "busy",
      "failed",
      "not_set_up",
      "split_gone",
      "currency",
      "sign_in_again",
      "stopped",
    ] as const)
      expect(await list(link({ problem }))).not.toMatch(/finance\.|links\.|_/);
    for (const state of ["waiting", "same", "left_out", "locked", "empty", "not_read"] as const)
      expect(
        await list(link({ months: [month({ state, parts: state === "empty" ? [] : [part()] })] })),
      ).not.toMatch(/finance\.|links\.|_/);
  });
});
