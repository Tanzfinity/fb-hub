import { describe, expect, it } from "vitest";
import { pagesOnce, type Menu } from "./menu-map";
import messages from "@/messages/en-GB.json";

/** The words at a key of the messages file. */
const word = (key: string) =>
  key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], messages);

/**
 * One name for each page (owner, 29/12/2026): what the menu calls it is the title at its top.
 * [the menu's key, the title's key]. "Cash and bills" is left out: it names a group of pages.
 */
const PAGES: [string, string][] = [
  ["checklists", "checklists.title"],
  ["tasks", "tasks.title"],
  ["handovers", "handovers.title"],
  ["briefings", "briefings.title"],
  ["departments", "departmentPage.indexTitle"],
  ["issues", "incidents.title"],
  ["maintenance", "maintenance.title"],
  ["equipment", "maintenance.register.title"],
  ["sops", "sops.title"],
  ["prep", "fnb.prep.title"],
  ["eightySix", "fnb.eightySix.title"],
  ["refusals", "fnb.refusals.title"],
  ["allergens", "allergens.title"],
  ["allergyCheck", "allergens.allergyCheck.title"],
  ["staffMenus", "allergens.menus.title"],
  ["costing", "stock.costing.title"],
  ["stock", "stock.title"],
  ["stockOrder", "stock.order.title"],
  ["deliveries", "stock.deliveries.title"],
  ["stocktakes", "stock.stocktakes.title"],
  ["waste", "stock.waste.title"],
  ["suppliers", "stock.suppliers.title"],
  ["events", "events.title"],
  ["eventCalendar", "events.calendar.title"],
  ["eventEnquiries", "events.enquiries.title"],
  ["eventInvoices", "events.invoices.title"],
  ["eventTasks", "events.tasks.mineTitle"],
  ["eventRooms", "events.rooms.title"],
  ["eventSettings", "events.settings.title"],
  ["housekeeping", "housekeeping.title"],
  ["assignRooms", "housekeeping.assign.title"],
  ["lostProperty", "housekeeping.lost.title"],
  ["roomsSetup", "housekeeping.setup.title"],
  ["spa", "spa.dashboard.title"],
  ["spaDiary", "spa.diary.title"],
  ["spaMyDay", "spa.myDay.title"],
  ["spaBookings", "spa.bookings.title"],
  ["spaWaitlist", "spa.waitlist.title"],
  ["spaVouchers", "spa.vouchers.title"],
  ["spaTreatments", "spa.treatments.title"],
  ["spaPackages", "spa.packages.title"],
  ["spaSettings", "spa.setup.title"],
  ["rota", "rota.title"],
  ["weekPlan", "rota.weekPlan.title"],
  ["labour", "rota.planning.title"],
  ["requests", "requests.title"],
  ["teamRequests", "requests.review.title"],
  ["leave", "rota.leave.title"],
  ["clock", "time.clock.title"],
  ["timesheets", "time.sheets.title"],
  ["absence", "absence.report.title"],
  ["staff", "staff.title"],
  ["newStarters", "staff.newStarters.title"],
  ["skills", "staff.skills.matrixTitle"],
  ["qualifications", "competency.title"],
  ["pay", "hr.payPage.title"],
  ["sicknessCost", "hr.sickness.title"],
  ["hrLog", "hr.log.title"],
  ["shiftNotice", "shiftNotice.title"],
  ["onboardingSteps", "staff.onboarding.stepsTitle"],
  ["joinersLeavers", "staff.leaving.title"],
  ["contracts", "rota.people.title"],
  ["hrDocuments", "hr.documents.page.title"],
  ["hrLetters", "hr.letters.title"],
  ["unionStatement", "hr.union.title"],
  ["hrSetup", "hr.setup.title"],
  ["surveys", "hr.listening.titles.surveys"],
  ["activities", "hr.listening.titles.activities"],
  ["hrQuestions", "hr.listening.titles.questions"],
  ["cases", "hr.cases.title"],
  ["hrPlan", "hr.plan.titles.trends"],
  ["headcount", "hr.plan.titles.headcount"],
  ["hrChanges", "hr.plan.titles.changes"],
  ["payBands", "hr.payBands.title"],
  ["tips", "hr.tips.title"],
  ["benefits", "hr.benefits.title"],
  ["hiring", "hr.hiring.title"],
  ["financeBills", "finance.costs.title"],
  ["foodSafety", "foodSafety.temperatures.title"],
  ["cleaning", "foodSafety.cleaning.title"],
  ["deliveryChecks", "foodSafety.deliveries.title"],
  ["haccp", "foodSafety.haccp.title"],
  ["approvedSuppliers", "foodSafety.suppliers.title"],
  ["records", "foodSafety.records.title"],
  ["audits", "audits.title"],
  ["auditActions", "audits.actionsTitle"],
  ["regulatory", "regulatory.title"],
  ["licences", "regulatory.licences.title"],
  ["martynsLaw", "regulatory.martynsLaw.title"],
  ["reports", "reportsHub.title"],
  ["performance", "performance.title"],
  ["workforceReports", "workforceReports.title"],
  ["takings", "takings.title"],
  ["finance", "finance.start.title"],
];

describe("one name for each page", () => {
  it.each(PAGES)("%s", (page, title) => {
    expect(word(title)).toBeTypeOf("string");
    expect(word(title)).toBe(word(`app.menus.pages.${page}`));
  });

  // The rows of links staff have on a phone, and the area pages, name them the same way.
  it.each([
    ["allergens", "allergens"],
    ["approvedSuppliers", "approvedSuppliers"],
    ["haccp", "haccp"],
    ["finance", "finance"],
    ["labour", "labour"],
    ["pay", "pay"],
    ["regulatory", "regulatory"],
    ["requests", "requests"],
    ["stock", "stock"],
    ["suppliers", "suppliers"],
    ["spaSettings", "spaSetup"],
  ])("%s in the rows of links", (page, nav) => {
    expect(word(`app.nav.${nav}`)).toBe(word(`app.menus.pages.${page}`));
  });
});

describe("pagesOnce", () => {
  const item = (href: string, label: string) => ({ href, label, icon: "x" });
  const menus = [
    {
      key: "events",
      label: "Events",
      columns: [
        {
          key: "events",
          label: null,
          pages: [
            { ...item("/e", "Events"), page: "events" },
            {
              ...item("/set", "Event settings"),
              page: "eventSettings",
              inside: [item("/set/rooms", "Rooms list"), item("/set", "Set-up home")],
            },
          ],
        },
      ],
    },
  ] as unknown as Menu[];

  it("lists each address once, under the menu's name", () => {
    const pages = pagesOnce({
      home: item("/", "Home"),
      nav: [item("/", "Overview"), item("/e", "Events and function sheets"), item("/me", "Me")],
      menus,
      settings: [item("/help", "Help"), { ...item("https://x", "Out"), external: true }],
    });
    expect(pages.map((p) => [p.href, p.label])).toEqual([
      ["/", "Home"],
      ["/e", "Events"],
      ["/me", "Me"],
      ["/set/rooms", "Rooms list"],
      ["/set", "Set-up home"],
      ["/help", "Help"],
    ]);
  });
});
