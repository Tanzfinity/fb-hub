import { prerender } from "react-dom/static";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@/core/tenancy";
import messages from "@/messages/en-GB.json";
import type { DeptRotaDay, DeptShift } from "../dept-day";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
const NOW = vi.hoisted(() => ({ ms: Date.parse("2026-12-22T12:00:00Z") }));
vi.mock("@/core/time", async (real) => ({
  ...(await real<typeof import("@/core/time")>()),
  nowMs: () => NOW.ms,
}));
const load = vi.hoisted(() => vi.fn());
vi.mock("../dept-day", async (real) => ({
  ...(await real<typeof import("../dept-day")>()),
  loadDeptRotaDay: load,
}));

import { ROTA_ROWS, TodayRotaPanel, TodayRotaSkeleton } from "./today-rota-panel";

const DAY = "2026-12-22";
const shift = (id: string, from: string, to: string, over: Partial<DeptShift> = {}): DeptShift => ({
  id,
  locationId: "loc",
  membershipId: `m-${id}`,
  name: `Person ${id}`,
  startsAt: `${DAY}T${from}:00Z`,
  endsAt: `${DAY}T${to}:00Z`,
  breakMinutes: 0,
  breakStart: null,
  roleLabel: "Waiter",
  training: false,
  draft: false,
  changed: false,
  ...over,
});
const ws = (permissions = ["rota.view", "rota.manage"]) =>
  ({
    organisation: { id: "org", slug: "oak" },
    permissions: new Set(permissions),
    locations: [{ id: "loc", name: "Oak House", created_at: "" }],
  }) as unknown as Workspace;

async function render(node: React.ReactNode) {
  const { prelude } = await prerender(
    <NextIntlClientProvider locale="en-GB" messages={messages}>
      {node}
    </NextIntlClientProvider>,
  );
  return (await new Response(prelude).text()).replaceAll("<!-- -->", "").replaceAll("&#x27;", "'");
}
const panel = (over: Partial<DeptRotaDay> = {}, w = ws(), location: string | null = "loc") => {
  load.mockResolvedValue({
    data: { day: DAY, shifts: [], levels: [], noDepartment: 0, ...over },
    error: null,
  });
  return render(
    <TodayRotaPanel ws={w} dept={{ id: "dept", name: "Restaurant", location_id: location }} />,
  );
};

beforeEach(() => load.mockReset());

describe("TodayRotaPanel", () => {
  it("shows name, times, role, break and state in words, with one h2", async () => {
    const html = await panel({
      shifts: [
        shift("a", "09:00", "17:00", { breakMinutes: 30, breakStart: "13:00" }),
        shift("b", "14:00", "22:00", { breakMinutes: 30 }),
        shift("c", "18:00", "23:00"),
        shift("d", "06:00", "11:00"),
      ],
    });
    expect(html.match(/<h2/g)).toHaveLength(1);
    for (const words of [
      "Today's rota",
      "1 person on now · 4 people today",
      "09:00–17:00",
      "Waiter · Break 13:00, 30m",
      "30m break, time not set",
      "No break planned",
      "On now",
      "Next",
      "Later",
      "Finished",
    ])
      expect(html).toContain(words);
  });

  it("marks unpublished and changed shifts", async () => {
    const html = await panel({
      shifts: [
        shift("a", "09:00", "17:00", { draft: true }),
        shift("b", "09:00", "17:00", { changed: true }),
      ],
    });
    expect(html).toContain(">Not published yet<");
    expect(html).toContain("Changed, not published yet");
  });

  it("lists open shifts and missing cover as gaps", async () => {
    const html = await panel({
      shifts: [shift("o", "17:00", "23:00", { membershipId: null, name: null })],
      levels: [
        {
          id: "l",
          locationId: "loc",
          startTime: "17:00",
          endTime: "23:00",
          headcount: 2,
          roleLabel: null,
        },
      ],
    });
    expect(html).toContain("Open shift, 17:00 to 23:00");
    expect(html).toContain("2 more people needed, 17:00 to 23:00");
    expect(html).toContain("1 open shift would help if filled");
    expect(html).not.toContain("No gaps");
  });

  it("says no staffing levels are set, never no gaps", async () => {
    const html = await panel({ shifts: [shift("a", "09:00", "17:00")] });
    expect(html).toContain("No staffing levels are set");
    expect(html).not.toContain("No gaps");
  });

  it("says levels are not shown, not that none are set, to people who cannot see them", async () => {
    const html = await panel(
      { shifts: [shift("a", "09:00", "17:00")], levels: null },
      ws(["rota.view"]),
    );
    expect(html).toContain("Staffing levels are not shown to you");
    expect(html).not.toContain("No staffing levels are set");
    expect(html).not.toContain("/rota/shifts/");
  });

  it("says a failed read is a failure, with Try again, and never an empty rota", async () => {
    load.mockResolvedValue({ data: null, error: "failed" });
    const html = await render(
      <TodayRotaPanel ws={ws()} dept={{ id: "dept", name: "Bar", location_id: "loc" }} />,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("could not be loaded");
    expect(html).toMatch(/<a href=""[^>]*>Try again<\/a>/);
    expect(html).not.toContain("Nobody");
  });

  it("shows a clear empty state, and nothing at all when hidden", async () => {
    expect(await panel()).toContain("Nobody is on the rota today");
    load.mockResolvedValue({ data: null, error: "hidden" });
    expect(
      await render(
        <TodayRotaPanel ws={ws()} dept={{ id: "dept", name: "Bar", location_id: "loc" }} />,
      ),
    ).toBe("");
  });

  it("mentions shifts with no department, and a name it cannot show", async () => {
    const html = await panel({
      shifts: [shift("a", "09:00", "17:00", { name: null })],
      noDepartment: 2,
    });
    expect(html).toContain("2 shifts at this property today have no department");
    expect(html).toContain("Name not available");
  });

  it("names the property only for a business-wide department", async () => {
    const shifts = [shift("a", "09:00", "17:00")];
    expect(await panel({ shifts }, ws(), null)).toContain("Oak House");
    expect(await panel({ shifts })).not.toContain("Oak House");
  });

  it("keeps a long day short, with Show more", async () => {
    const html = await panel({
      shifts: Array.from({ length: ROTA_ROWS + 3 }, (_, i) => shift(`${i}`, "09:00", "17:00")),
    });
    expect(html.match(/\/rota\/shifts\//g)).toHaveLength(ROTA_ROWS);
    expect(html).toContain("Show more (3)");
  });

  it("has a skeleton hidden from screen readers", async () => {
    expect(await render(<TodayRotaSkeleton />)).toContain('aria-hidden="true"');
  });
});
