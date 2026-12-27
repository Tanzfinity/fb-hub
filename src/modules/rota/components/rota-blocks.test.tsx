import { readFileSync } from "node:fs";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import type { RotaBoardProps } from "./rota-board";

/** The week grid as solid blocks (owner, 27/12/2026): the classes `raised.css` draws. */
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/app/x/rota",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("../board-actions", () => ({ revertRotaWeek: vi.fn(), reviewRotaChanges: vi.fn() }));
vi.mock("../calendar-actions", () => ({ setWeekLock: vi.fn() }));
vi.mock("../leave-actions", () => ({}));
vi.mock("../build-actions", () => ({}));
vi.mock("../notice-actions", () => ({}));
vi.mock("../actions", () => ({}));

const { RotaBoard } = await import("./rota-board");

type Shift = RotaBoardProps["shifts"][number];
const day = { date: "2026-12-21", label: "Mon 21/12", long: "Monday 21/12/2026" };
const shift = (over: Partial<Shift>): Shift => ({
  id: "s1",
  membershipId: "p1",
  departmentId: "d1",
  startsAt: "2026-12-21T09:00:00Z",
  endsAt: "2026-12-21T17:00:00Z",
  breakMinutes: 30,
  breakStart: null,
  roleLabel: "Bartender",
  notes: null,
  isTraining: false,
  requiredSkillId: null,
  status: "published",
  changed: false,
  ...over,
});
const board = (over: Partial<RotaBoardProps>) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      <RotaBoard
        {...({
          orgSlug: "x",
          locationId: "l1",
          week: day.date,
          today: "2026-12-27",
          days: [day],
          people: [
            {
              membershipId: "p1",
              name: "Maya Ali",
              role: "Bartender",
              contracted: null,
              employmentType: null,
              isSelf: false,
              group: "d1",
              tagIds: [],
              defaultDepartment: null,
            },
          ],
          others: [],
          shifts: [shift({})],
          daysOff: [],
          leave: [],
          unavailable: {},
          departments: [{ id: "d1", name: "Bar", colour: "violet", kind: "bar", spa: false }],
          plannable: [],
          requireDepartment: false,
          leaveTypes: [],
          templates: [],
          bankHolidays: {},
          targetHours: {},
          shiftWarnings: {},
          personWarnings: {},
          group: "department",
          tags: [],
          locked: false,
          canLock: false,
          dayInfo: {},
          bands: [],
          hoursBudget: null,
          weekPlanHref: null,
          manager: true,
          shiftHref: "/s",
          employmentLabels: {},
          ...over,
        } as unknown as RotaBoardProps)}
      />
    </NextIntlClientProvider>,
  );
/** The class list of the shift's button. */
const block = (html: string) =>
  /class="([^"]*)"/.exec(/<button[^>]*\bdept-tint\b[^>]*>/.exec(html)![0])![1].split(" ");

describe("a shift in the week grid", () => {
  it("is a solid block in its department's colour, and keeps the tint for phones and paper", () => {
    expect(block(board({}))).toEqual(
      expect.arrayContaining(["block-3d", "dept-violet", "dept-tint", "dept-edge"]),
    );
    expect(block(board({}))).not.toEqual(expect.arrayContaining(["block-3d-draft"]));
  });
  it("a draft and a changed shift are marked, in words too", () => {
    const draft = board({ shifts: [shift({ status: "draft" })] });
    expect(block(draft)).toContain("block-3d-draft");
    expect(draft).toMatch(/aria-label="[^"]*Bar, Draft"/);
    const changed = board({ shifts: [shift({ changed: true })] });
    expect(block(changed)).toEqual(expect.arrayContaining(["block-3d-changed", "ring-warning"]));
    expect(changed).toMatch(/aria-label="[^"]*Bar, Changed/);
  });
  it("a department without a colour is slate", () => {
    const departments = [{ id: "d1", name: "Bar", colour: "", kind: "bar", spa: false }];
    expect(block(board({ departments }))).toContain("dept-slate");
  });
  it("warning and training marks sit on a white square, with their words", () => {
    const html = board({
      shifts: [shift({ isTraining: true })],
      shiftWarnings: { s1: ["Under 11 hours' rest"] },
    });
    expect(html).toMatch(/<svg[^>]*class="[^"]*\bblock-mark block-mark-info\b/);
    expect(html).toMatch(/<svg[^>]*class="[^"]*\bblock-mark\b(?! block-mark-info)/);
    expect(html).toMatch(/aria-label="[^"]*Under 11 hours/);
  });
  it("a day somebody cannot work is hatched and still says so", () => {
    const html = board({ shifts: [], unavailable: { "p1|2026-12-21": "Not available all day" } });
    expect(html).toMatch(/<td[^>]*class="[^"]*\brota-off\b/);
    expect(html).toContain("Not available all day</span>");
    expect(board({})).not.toMatch(/<td[^>]*rota-off/);
  });
});

describe("a department's row", () => {
  it("is a tab with its icon and the same words", () => {
    const html = board({});
    const row = html.slice(html.indexOf("dept-tab-row"), html.indexOf("Maya Ali"));
    expect(row).toContain("dept-tab ");
    expect(row).toContain('data-icon="glass"');
    expect(row).toContain("Bar · 1 person · 7.5 h");
    expect(row).toContain("dept-swatch");
    expect(html).toMatch(/<th[^>]*class="[^"]*\bdept-tab-side\b/);
  });
  it("shows the flower for the department the spa settings name", () => {
    const html = board({
      departments: [{ id: "d1", name: "Wellness", colour: "pink", kind: "other", spa: true }],
    });
    expect(html).toContain('data-icon="flower"');
  });
});

describe("where the rota gets its icons", () => {
  const data = readFileSync("src/modules/rota/data.ts", "utf8");
  it("reads each department's kind, and the spa's department only with the Spa module", () => {
    expect(data).toContain('.select("id, name, colour, kind")');
    expect(data).toMatch(
      /ws\.enabledModules\.has\("spa"\)[\s\S]{0,40}\.from\("spa_settings"\)[\s\S]{0,40}"department_id"/,
    );
  });
  it("the filter pills use the same icons and keep the colour bar for phones", () => {
    const pills = readFileSync("src/modules/rota/components/view-toolbar.tsx", "utf8");
    expect(pills).toContain("<DepartmentIcon");
    expect(pills).toContain("dept-swatch h-3.5 w-1.5");
  });
  it("2 weeks and chosen dates draw the same blocks, small", () => {
    const range = readFileSync("src/app/app/[orgSlug]/rota/range/page.tsx", "utf8");
    expect(range).toContain("block-3d block-3d-small");
    expect(range).toContain("block-3d-draft");
  });
});
