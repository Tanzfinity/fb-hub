import type { ReactNode } from "react";
import { prerender } from "react-dom/static";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { fakeSupabase, type FakeResult } from "@/test/fake-supabase";

/**
 * Food and Beverage, Stock and Events pages keep their forms behind a button (`?new=…`), a row or a
 * tab. Each one must still be there and send the action and fields it always sent.
 */
const state = vi.hoisted(() => ({ client: {} as unknown, may: true, without: "" }));
const names = vi.hoisted(
  () => (list: string) => Object.fromEntries(list.split(" ").map((n) => [n, n])) as object,
);
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
  usePathname: () => "/app/test",
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/components/app-shell/page-header", () => ({
  PageHeader: ({ title, description, actions }: Record<string, ReactNode>) => (
    <header>
      <h1>{title}</h1>
      <p>{description}</p>
      {actions}
    </header>
  ),
}));
vi.mock("@/components/app-shell/section-tabs", () => ({
  EventsTabs: () => null,
  StockTabs: () => null,
}));
vi.mock("./_hubs/fnb-tabs", () => ({ FnbTabs: () => null }));
vi.mock("@/components/forms/action-form", () => ({
  ActionForm: ({ action, children }: { action: unknown; children: ReactNode }) => (
    <form data-action={String(action)}>{children}</form>
  ),
}));
vi.mock("@/modules/fnb/actions", () =>
  names(
    "addPrepTask buildPrepList closePrepList setPrepTaskStatus savePrepTask savePrepItem archivePrepItem markEightySix backEightySix recordRefusal reviewRefusal addRefusalNote setRefusalTextMonths",
  ),
);
vi.mock("@/modules/stock/actions", () =>
  names(
    "bookDelivery startStocktake recordWaste approveStocktake cancelStocktake recordCount submitStocktake adjustStock setItemArchived saveItem saveSupplier setSupplierArchived",
  ),
);
vi.mock("@/modules/events/actions", () =>
  names(
    "deleteTask issueSheet saveTask setEventStatus setFinalNumbers setTaskDone setSheetReaders addMenu withdrawMenu menuLink saveSpace setSpaceArchived saveField moveField setFieldArchived duplicateTemplate setTemplateArchived saveEvent",
  ),
);
vi.mock("@/core/tenancy", () => ({
  can: (_: unknown, key: string) => state.may && key !== state.without,
  requireModule: () => {},
  requirePermission: () => {},
  getWorkspace: async () => ({
    organisation: {
      id: "o1",
      slug: "test",
      name: "Test",
      created_at: "2007-03-14T10:00:00Z",
    },
    user: { id: "u1" },
    membershipId: "m1",
    departmentIds: new Set(),
    wholePropertyLocationIds: new Set(["l1"]),
    permissions: new Set(["events.manage"]),
    enabledModules: new Set(["stock", "events", "allergens", "daily_operations"]),
  }),
}));
vi.mock("@/core/properties", () => {
  const properties = [{ id: "l1", name: "Hotel" }];
  return {
    listMyProperties: async () => properties,
    getCurrentProperty: async () => ({ current: properties[0], properties }),
  };
});
vi.mock("@/core/kitchen-boards", () => ({
  kitchenBoards: async () => ({ failed: false, prep: true, eightySix: true }),
}));
vi.mock("@/core/people", () => ({
  displayName: () => "Rhys Lewis",
  listPeople: async () => [{ userId: "u2", name: "Rhys Lewis" }],
  listPeopleEver: async () => [{ userId: "u9", name: "Mina Ford" }],
  listFormerPeople: async () => [{ membershipId: "m9", userId: "u9", name: "Mina Ford" }],
  withCurrent: async (_: unknown, people: unknown[]) => people,
  listTeam: async () => [{ membershipId: "m2", userId: "u2", name: "Rhys Lewis" }],
}));
vi.mock("@/core/department-kind", () => ({
  departmentCover: async () => ({ covers: () => true, failed: false }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => state.client }));

import RefusalsPage from "./bar/refusals/page";
import EightySixPage from "./eighty-six/page";
import EventPage from "./events/[eventId]/page";
import EventsPage from "./events/page";
import RoomsPage from "./events/rooms/page";
import EventSettingsPage from "./events/settings/page";
import PrepLibraryPage from "./kitchen/prep/library/page";
import PrepPage from "./kitchen/prep/page";
import DeliveriesPage from "./stock/deliveries/page";
import ItemPage from "./stock/items/[itemId]/page";
import StockPage from "./stock/page";
import StocktakePage from "./stock/stocktakes/[stocktakeId]/page";
import StocktakesPage from "./stock/stocktakes/page";
import SuppliersPage from "./stock/suppliers/page";

type Results = Record<string, FakeResult>;
const m = messages;
const ID = "11111111-1111-4111-8111-111111111111";

async function render(page: unknown, results: Results = {}, sp = {}, params = {}) {
  state.client = fakeSupabase(results);
  const node = await (page as (p: unknown) => Promise<ReactNode>)({
    params: Promise.resolve({ orgSlug: "test", ...params }),
    searchParams: Promise.resolve(sp),
  });
  const { prelude } = await prerender(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      {node}
    </NextIntlClientProvider>,
  );
  return (await new Response(prelude).text())
    .replaceAll("<!-- -->", "")
    .replaceAll("&#x27;", "'")
    .replaceAll("&amp;", "&");
}

/** The forms on the page: the action each one calls and the names it sends, in order. */
function forms(html: string) {
  return [...html.matchAll(/<form data-action="([^"]*)">([^]*?)<\/form>/g)].map(
    ([, action, body]) => ({
      action,
      fields: [
        ...new Set(
          [...body.matchAll(/<(?:input|select|textarea)[^>]*?\sname="([^"]*)"/g)].map((x) => x[1]),
        ),
      ].filter((n) => !n.startsWith("$")),
    }),
  );
}
const sends = (html: string, action: string) =>
  forms(html).find((f) => f.action === action)?.fields;

beforeEach(() => {
  vi.clearAllMocks();
  state.may = true;
  state.without = "";
});

const list = { id: "p1", period: "all_day", closed_at: null, list_date: "2026-12-23" };
const task = (over = {}) => ({
  id: "k1",
  list_id: "p1",
  name: "Dice onions",
  quantity: 3,
  unit: "kg",
  status: "todo",
  assigned_to: null,
  note: null,
  section: null,
  ...over,
});
const item = {
  id: ID,
  location_id: "l1",
  name: "House gin",
  category: "alcohol",
  unit: "bottle",
  storage_area: "Bar store",
  supplier_id: "s1",
  supplier_code: null,
  par_level: 6,
  reorder_level: 2,
  on_hand: 1,
  last_counted_at: null,
  archived_at: null,
};
const event = {
  id: ID,
  location_id: "l1",
  space_id: null,
  title: "Smith wedding",
  event_type: "wedding",
  status: "confirmed",
  starts_at: "2027-06-01T12:00:00Z",
  ends_at: "2027-06-01T20:00:00Z",
  guests: 80,
  final_guests: null,
  final_numbers_due: null,
  layout: null,
  team_notes: null,
  coordinator_id: null,
  sheet_version: 0,
  sheet_changed_at: null,
  sheet_issued_at: null,
  cancelled_reason: null,
};
const eventReads: Results = {
  ev_events: { data: event },
  ev_sheet_lines: { data: [{ section: "food", description: "Canapés", quantity: 80 }] },
  ev_tasks: {
    data: [
      {
        id: "k1",
        title: "Order cake",
        due_on: "2026-01-02",
        assignee_id: "u1",
        done_at: null,
        done_by: null,
      },
    ],
  },
};
const openEvent = (tab?: string, reads: Results = eventReads) =>
  render(EventPage, reads, tab ? { tab } : {}, { eventId: ID });

describe("kitchen prep, 86 and refusals", () => {
  const day: Results = { fnb_prep_lists: { data: [list] }, fnb_prep_tasks: { data: [task()] } };

  it("adds a prep task from the button and keeps every status and the close button", async () => {
    const closed = await render(PrepPage, day);
    expect(closed).toContain("new=task#new-task");
    const statuses = forms(closed).filter((f) => f.action === "setPrepTaskStatus");
    expect(statuses.length).toBeGreaterThan(1);
    for (const f of statuses) expect(f.fields).toEqual(["orgSlug", "taskId", "status"]);
    for (const status of ["done", "doing", "not_needed"])
      expect(closed).toContain(`name="status" value="${status}"`);
    expect(closed).toContain(m.fnb.prep.close);
    const open = await render(PrepPage, day, { new: "task" });
    expect(open).toContain('id="new-task"');
    expect(open).toContain('name="name"');
  });

  it("adds, changes, archives and restores prep items on the one list", async () => {
    const prep = { id: "i1", name: "Onions", section: null, department_id: null, par: 2 };
    const reads: Results = {
      fnb_prep_items: {
        data: [
          { ...prep, unit: "kg", sort: 1, archived_at: null },
          { ...prep, id: "i2", name: "Leeks", unit: "kg", sort: 2, archived_at: "2026-01-01" },
        ],
      },
    };
    const page = await render(PrepLibraryPage, reads);
    const fields = ["name", "section", "departmentId", "par", "unit", "sort"];
    expect(sends(page, "savePrepItem")).toEqual(["orgSlug", "locationId", "itemId", ...fields]);
    expect(page).toContain('name="archive" value="1"');
    expect(page).toContain('name="archive" value="0"');
    const add = await render(PrepLibraryPage, reads, { new: "item" });
    expect(sends(add, "savePrepItem")).toEqual(["orgSlug", "locationId", ...fields]);
  });

  it("takes an item off the menu from the button", async () => {
    const page = await render(EightySixPage);
    expect(page).toContain("?new=item#new-item");
    expect(sends(page, "markEightySix")).toBeUndefined();
    expect(sends(await render(EightySixPage, {}, { new: "item" }), "markEightySix")).toEqual([
      "orgSlug",
      "locationId",
      "name",
      "area",
      "reason",
      "note",
    ]);
  });

  it("records a refusal from the button, with the review and note on its row", async () => {
    const row = (id: string) => ({
      id,
      occurred_at: "2026-12-22T21:00:00Z",
      recorded_by: "u2",
      area: "bar",
      product: "alcohol",
      reason: "no_id",
      id_type: null,
      description: null,
      witness_id: null,
      reviewed_at: null,
      reviewed_by: null,
    });
    const reads: Results = { fnb_refusals: { data: [row("r1"), row("r2")] } };
    const page = await render(RefusalsPage, reads, { refusal: "r2" });
    expect(page).toContain("new=refusal#new-refusal");
    expect(sends(page, "reviewRefusal")).toEqual(["orgSlug", "refusalId"]);
    expect(sends(page, "addRefusalNote")).toEqual(["orgSlug", "refusalId", "body"]);
    // The one a link names is first, and the only one open.
    expect(page.match(/name="refusalId" value="(r\d)"/)?.[1]).toBe("r2");
    expect(page.match(/<details[^>]*\sopen=/g)).toHaveLength(1);
    const add = await render(RefusalsPage, reads, { new: "refusal" });
    expect(sends(add, "recordRefusal")).toEqual([
      ...["orgSlug", "locationId", "occurredAt", "area", "product"],
      ...["reason", "idType", "description", "witnessId"],
    ]);
  });

  it("opens the refusals of a month twenty years back, and lets the business choose how long the words stay", async () => {
    const old = await render(RefusalsPage, {}, { month: "2007-07" });
    expect(old).toContain("July 2007");
    expect(old).toContain(m.common.months.none);
    expect(old).toContain("?month=2007-06");
    expect(old).toContain("?month=2007-08");
    expect(sends(old, "setRefusalTextMonths")).toEqual(["orgSlug", "months"]);
    state.without = "org.manage";
    expect(sends(await render(RefusalsPage), "setRefusalTextMonths")).toBeUndefined();
  });

  it.each([
    ["stocktakes", StocktakesPage],
    ["stock deliveries", DeliveriesPage],
  ])("opens the %s of a month twenty years back", async (_, Page) => {
    const old = await render(Page, {}, { month: "2007-07" });
    expect(old).toContain("July 2007");
    expect(old).toContain(m.common.months.none);
    expect(old).toContain("?month=2007-06");
  });
});

describe("stock", () => {
  const reads: Results = {
    st_items: { data: [item] },
    st_item_costs: { data: [{ item_id: ID, unit_cost_pence: 1850 }] },
    suppliers: { data: [{ id: "s1", name: "Drinks Co", archived_at: null }] },
  };

  it("keeps the figures, the filters and the costing link above one list", async () => {
    const page = await render(StockPage, reads);
    expect(page).toContain("1 of 1 items");
    expect(page).toContain("£18.50");
    expect(page).toContain(m.stock.levels.low);
    expect(page).toContain('href="/app/test/stock/costing"');
    expect(page).toContain('href="/app/test/stock?view=low"');
    expect(page).toContain('href="/app/test/stock?archived=1"');
    expect(page).toContain('name="category"');
    expect(page).toContain(m.stock.disclaimer);
    // Changing the type keeps the other choices.
    const low = await render(StockPage, reads, { view: "low", category: "food" });
    expect(low).toContain('name="view" value="low"');
    expect(low).toContain(m.stock.items.noneFiltered);
    expect(low).toContain('href="/app/test/stock?category=food"');
  });

  it("does not show costs or the costing link to someone who may not manage stock", async () => {
    state.may = false;
    const page = await render(StockPage, reads);
    expect(page).toContain("House gin");
    expect(page).not.toContain("£");
    expect(page).not.toContain("stock/costing");
    expect(page).not.toContain("archived=1");
  });

  it("shows a stocktake's result before the database has the moved figure", async () => {
    const take = {
      id: ID,
      location_id: "l1",
      status: "approved",
      category: null,
      started_by: "u",
      started_at: "2026-12-20T09:00:00Z",
      note: null,
    };
    const lines = [{ item_id: ID, expected: 5, counted: 4, difference: -1, value_pence: -1850 }];
    const page = await render(
      StocktakePage,
      { ...reads, st_stocktakes: { data: take }, st_stocktake_lines: { data: lines } },
      {},
      { stocktakeId: ID },
    );
    expect(page).toContain(m.stock.results.expected);
    expect(page).not.toContain("NaN");
    expect(page).not.toContain(m.stock.results.movedNote);
  });

  it("books a delivery and starts a stocktake from their buttons", async () => {
    expect(await render(DeliveriesPage, reads)).toContain("?new=delivery#new-delivery");
    const delivery = await render(DeliveriesPage, reads, { new: "delivery" });
    for (const id of ["del-supplier", "del-ref", "del-item-0", "del-qty-0", "del-cost-0"])
      expect(delivery).toContain(`id="${id}"`);
    expect(delivery).toContain(m.stock.deliveries.save);

    expect(await render(StocktakesPage)).toContain("?new=stocktake#new-stocktake");
    const take = await render(StocktakesPage, {}, { new: "stocktake" });
    expect(sends(take, "startStocktake")).toEqual(
      expect.arrayContaining(["orgSlug", "locationId", "category"]),
    );
    // One is already running: carry on with it, never start another.
    const running = await render(
      StocktakesPage,
      { st_stocktakes: { data: [{ id: "t1", status: "in_progress", items_counted: null }] } },
      { new: "stocktake" },
    );
    expect(sends(running, "startStocktake")).toBeUndefined();
    expect(running).toContain("/stock/stocktakes/t1");
  });

  it("keeps an item's details, edit and archive on one tab, and history and adjusting on the other", async () => {
    const one: Results = {
      ...reads,
      st_items: { data: item },
      st_movements: {
        data: [{ id: "v1", kind: "opening", quantity_change: 1, quantity_after: 1 }],
      },
    };
    const page = await render(ItemPage, one, {}, { itemId: ID });
    expect(page).toContain("1 bottle · Reorder");
    expect(sends(page, "saveItem")).toEqual([
      ...["orgSlug", "itemId", "name", "category", "unit", "storageArea"],
      ...["supplierId", "supplierCode", "cost", "costPer", "reorder", "par"],
    ]);
    expect(sends(page, "setItemArchived")).toEqual(["orgSlug", "itemId", "archived"]);
    const moves = await render(ItemPage, one, { tab: "movements" }, { itemId: ID });
    expect(moves).toContain(m.stock.movements.opening);
    expect(sends(moves, "adjustStock")).toEqual(
      expect.arrayContaining(["orgSlug", "itemId", "direction", "quantity", "reason", "note"]),
    );
  });

  it("names the supplier list so it is not mistaken for the food safety one", async () => {
    expect(await render(SuppliersPage, reads)).toContain("<h1>Stock suppliers</h1>");
    expect(await render(DeliveriesPage, reads)).toContain("<h1>Stock deliveries</h1>");
  });
});

describe("events", () => {
  it("lists events with their date, and says when a sheet is not issued", async () => {
    const page = await render(EventsPage, { ev_events: { data: [event] } });
    expect(page).toContain("01/06/2027");
    expect(page).toContain("13:00");
    expect(page).toContain(m.events.sheetNotIssued);
    expect(page).toContain('href="/app/test/events?view=past"');
  });

  it("keeps booking, status and numbers on the overview, and warns there about the rest", async () => {
    const page = await openEvent();
    expect(page).toContain(m.events.sheetNotIssued);
    expect(page).toContain("1 overdue");
    expect(page).toContain(m.events.organiserPrivate);
    expect(sends(page, "setFinalNumbers")).toEqual(["orgSlug", "eventId", "finalGuests"]);
    const cancel = forms(page).filter((f) => f.action === "setEventStatus");
    expect(cancel.at(-1)?.fields).toEqual(["orgSlug", "eventId", "status", "reason"]);
  });

  it("keeps issuing, the menu with its readers, and the tasks on their tabs", async () => {
    const sheet = await openEvent("sheet");
    expect(sends(sheet, "issueSheet")).toEqual(["orgSlug", "eventId"]);
    expect(sheet).toContain(`/events/${ID}/sheet/edit`);
    expect(sheet).toContain(m.events.sheet.issueHint);

    const menu = await openEvent("menu");
    expect(menu).toContain(m.events.menu.note);
    expect(menu).toContain('type="file"');
    expect(sends(menu, "setSheetReaders")).toEqual(["orgSlug", "eventId"]);

    const tasks = await openEvent("tasks");
    expect(sends(tasks, "setTaskDone")).toEqual(["orgSlug", "taskId", "done"]);
    expect(sends(tasks, "deleteTask")).toEqual(["orgSlug", "taskId"]);
    expect(sends(tasks, "saveTask")).toEqual([
      ...["orgSlug", "eventId", "title", "dueOn", "assigneeId"],
    ]);
  });

  it("asks what has changed before a new version is issued", async () => {
    const page = await openEvent("sheet", {
      ...eventReads,
      ev_events: { data: { ...event, sheet_version: 1, sheet_changed_at: "2026-12-01T10:00:00Z" } },
    });
    expect(sends(page, "issueSheet")).toEqual(["orgSlug", "eventId", "note"]);
    expect(page).toContain(m.events.sheet.changedSince);
  });

  it("changes a room from its row and adds one from the button", async () => {
    const room = { id: "s1", name: "Ballroom", capacity_seated: 120, capacity_standing: null };
    const reads: Results = {
      ev_spaces: {
        data: [
          { ...room, notes: null, archived_at: null },
          { ...room, id: "s2", name: "Snug", notes: null, archived_at: "2026-01-01" },
        ],
      },
    };
    const page = await render(RoomsPage, reads);
    const fields = ["name", "seated", "standing", "notes"];
    expect(sends(page, "saveSpace")).toEqual(["orgSlug", "spaceId", ...fields]);
    expect(page).toContain('name="archived" value="1"');
    expect(page).toContain('name="archived" value="0"');
    const add = await render(RoomsPage, reads, { new: "room" });
    expect(sends(add, "saveSpace")).toEqual(["orgSlug", "locationId", ...fields]);
  });

  it("keeps every field and template control in settings", async () => {
    const field = { id: "f1", name: "Cake order", position: 1, archived_at: null };
    const template = { id: "t1", name: "Wedding", event_type: null, field_values: {}, lines: [] };
    const page = await render(EventSettingsPage, {
      ev_fields: { data: [field, { ...field, id: "f2", archived_at: "2026-01-01" }] },
      ev_sheet_templates: {
        data: [
          { ...template, archived_at: null },
          { ...template, id: "t2", archived_at: "2026-01-01" },
        ],
      },
    });
    const all = forms(page).map((f) => `${f.action}: ${f.fields.join(" ")}`);
    expect(new Set(all)).toEqual(
      new Set([
        "saveField: orgSlug fieldId name",
        "saveField: orgSlug name",
        "moveField: orgSlug fieldId direction",
        "setFieldArchived: orgSlug fieldId archived",
        "duplicateTemplate: orgSlug templateId",
        "setTemplateArchived: orgSlug templateId archived",
      ]),
    );
    expect(page).toContain("/settings/templates/new");
    expect(page).toContain("/settings/templates/t1");
  });
});
