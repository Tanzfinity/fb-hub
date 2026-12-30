import { getTranslations } from "next-intl/server";
import { getCurrentProperty } from "@/core/properties";
import { can, type Workspace } from "@/core/tenancy";
import { workforceReportAccess } from "@/core/workforce-reports";
import { LinkTabs } from "@/components/ui/link-tabs";
import { createClient } from "@/lib/supabase/server";
import { EVENTS_CALENDAR } from "./menu-map";
import { SectionTabList, type SectionTab } from "./section-tab-list";

/** Tabs for "Workforce": people, skills, onboarding steps, pay and the HR access log. */
export async function WorkforceTabs({ ws }: { ws: Workspace }) {
  const t = await getTranslations("app.sectionTabs");
  const tc = await getTranslations("competency");
  const base = `/app/${ws.organisation.slug}`;
  const tabs: SectionTab[] = [];
  if (ws.enabledModules.has("staff")) {
    tabs.push({ href: `${base}/staff`, label: t("people"), exact: true });
    if (ws.enabledModules.has("hr_pay") && (can(ws, "staff.reviews") || can(ws, "hr.view")))
      tabs.push({ href: `${base}/staff/goals`, label: t("goals") });
    if (ws.enabledModules.has("hr_pay") && can(ws, "hr.view"))
      tabs.push({ href: `${base}/staff/surveys`, label: t("surveys") });
    tabs.push({ href: `${base}/staff/skills`, label: t("skills") });
    if (can(ws, "staff.view")) tabs.push({ href: `${base}/staff/competency`, label: tc("tab") });
    if (can(ws, "staff.manage"))
      tabs.push({ href: `${base}/staff/onboarding`, label: t("onboarding") });
    if (can(ws, "staff.new_starters"))
      tabs.push({ href: `${base}/staff/new-starters`, label: t("newStarters") });
    if (can(ws, "people.manage"))
      tabs.push({ href: `${base}/staff/joiners-leavers`, label: t("joinersLeavers") });
    if (ws.enabledModules.has("hr_pay") && can(ws, "hr.view"))
      tabs.push({ href: `${base}/staff/documents`, label: t("hrDocuments") });
    if (ws.enabledModules.has("hr_pay") && (can(ws, "hr.hire") || can(ws, "hr.approve")))
      tabs.push({ href: `${base}/staff/hiring`, label: t("hiring") });
    if (ws.enabledModules.has("hr_pay") && can(ws, "hr.cases"))
      tabs.push({ href: `${base}/staff/cases`, label: t("cases") });
    if (ws.enabledModules.has("hr_pay") && (can(ws, "hr.view") || can(ws, "hr.cases")))
      tabs.push({
        href: `${base}/staff/hr-plan${can(ws, "hr.view") ? "" : "/changes"}`,
        label: t("hrPlan"),
      });
    if (ws.enabledModules.has("hr_pay") && can(ws, "pay.manage"))
      tabs.push({ href: `${base}/staff/pay`, label: t("pay") });
    if (workforceReportAccess(ws).any)
      tabs.push({ href: `${base}/staff/reports`, label: t("workforceReports") });
    if (ws.enabledModules.has("hr_pay") && can(ws, "audit.view"))
      tabs.push({ href: `${base}/staff/hr-log`, label: t("hrLog") });
  }
  return <SectionTabList tabs={tabs} label={t("workforceLabel")} />;
}

/** Tabs for "Allergens": the staff lookup and chart, then dishes, ingredients and suppliers for managers. */
export async function AllergenTabs({ ws }: { ws: Workspace }) {
  const t = await getTranslations("app.sectionTabs");
  const base = `/app/${ws.organisation.slug}/allergens`;
  const tabs: SectionTab[] = [
    { href: base, label: t("allergenLookup"), exact: true },
    { href: `${base}/check`, label: t("allergenCheck") },
    { href: `${base}/chart`, label: t("allergenChart") },
  ];
  if (can(ws, "allergens.manage") || can(ws, "allergens.approve")) {
    tabs.push({ href: `${base}/dishes`, label: t("allergenDishes") });
    tabs.push({ href: `${base}/menus`, label: t("allergenMenus") });
    tabs.push({ href: `${base}/ingredients`, label: t("allergenIngredients") });
    tabs.push({ href: `${base}/suppliers`, label: t("allergenSuppliers") });
  }
  return <SectionTabList tabs={tabs} label={t("allergensLabel")} />;
}

/** Tabs for "Food safety": temperatures, cleaning and deliveries, then set-up and records for managers. */
export async function FoodSafetyTabs({ ws }: { ws: Workspace }) {
  const t = await getTranslations("app.sectionTabs");
  const base = `/app/${ws.organisation.slug}/food-safety`;
  const tabs: SectionTab[] = [
    { href: base, label: t("fsTemperatures"), exact: true },
    { href: `${base}/cleaning`, label: t("fsCleaning") },
    { href: `${base}/deliveries`, label: t("fsDeliveries") },
  ];
  if (can(ws, "food_safety.record") || can(ws, "food_safety.manage")) {
    tabs.push({ href: `${base}/haccp`, label: t("fsHaccp") });
    tabs.push({ href: `${base}/suppliers`, label: t("fsSuppliers") });
  }
  if (can(ws, "food_safety.manage")) {
    tabs.push({ href: `${base}/equipment`, label: t("fsEquipment") });
    tabs.push({ href: `${base}/records`, label: t("fsRecords") });
  }
  return <SectionTabList tabs={tabs} label={t("foodSafetyLabel")} />;
}

/** Tabs for "Maintenance": open jobs, mine, closed, and the equipment register, in one row. */
export async function MaintenanceTabs({
  ws,
  view,
}: {
  ws: Workspace;
  view: "open" | "mine" | "closed" | "equipment";
}) {
  const t = await getTranslations("app.sectionTabs");
  const tm = await getTranslations("maintenance");
  const base = `/app/${ws.organisation.slug}/maintenance`;
  return (
    <LinkTabs
      label={t("maintenanceLabel")}
      tabs={[
        { href: base, label: tm("views.open"), active: view === "open" },
        { href: `${base}?view=mine`, label: tm("views.mine"), active: view === "mine" },
        { href: `${base}?view=closed`, label: tm("views.closed"), active: view === "closed" },
        { href: `${base}/equipment`, label: t("mtEquipment"), active: view === "equipment" },
      ]}
    />
  );
}

/** Tabs for "Housekeeping": the room board, then assignment (inspectors) and set-up (managers). */
export async function HousekeepingTabs({ ws }: { ws: Workspace }) {
  const t = await getTranslations("app.sectionTabs");
  const base = `/app/${ws.organisation.slug}/housekeeping`;
  const tabs: SectionTab[] = [{ href: base, label: t("hkBoard"), exact: true }];
  if (can(ws, "housekeeping.inspect") || can(ws, "housekeeping.manage"))
    tabs.push({ href: `${base}/assign`, label: t("hkAssign") });
  tabs.push({ href: `${base}/lost`, label: t("hkLost") });
  if (can(ws, "housekeeping.manage")) tabs.push({ href: `${base}/setup`, label: t("hkSetup") });
  return <SectionTabList tabs={tabs} label={t("housekeepingLabel")} />;
}

/**
 * Tabs for "Spa": dashboard, diary, my spa day, bookings, waitlist, vouchers (people who book or
 * manage) and (managers) treatments, packages and set-up. Every page checks access again.
 */
export async function SpaTabs({ ws }: { ws: Workspace }) {
  const t = await getTranslations("app.sectionTabs");
  const base = `/app/${ws.organisation.slug}/spa`;
  const tabs: SectionTab[] = [
    { href: base, label: t("spaDashboard"), exact: true },
    { href: `${base}/diary`, label: t("spaDiary") },
    { href: `${base}/my-day`, label: t("spaMyDay") },
    { href: `${base}/bookings`, label: t("spaBookings") },
    { href: `${base}/waitlist`, label: t("spaWaitlist") },
  ];
  if (can(ws, "spa.book") || can(ws, "spa.manage")) {
    tabs.push({ href: `${base}/vouchers`, label: t("spaVouchers") });
  }
  if (can(ws, "spa.manage")) {
    tabs.push({ href: `${base}/treatments`, label: t("spaTreatments") });
    tabs.push({ href: `${base}/packages`, label: t("spaPackages") });
    tabs.push({ href: `${base}/setup`, label: t("spaSetup") });
  }
  return <SectionTabList tabs={tabs} label={t("spaLabel")} />;
}

/** Tabs for "Finance". Set-up holds the questions (finance.manage), monthly sales and accounts: see SetupSwitch. */
export async function FinanceTabs({ ws }: { ws: Workspace }) {
  const t = await getTranslations("app.sectionTabs");
  const base = `/app/${ws.organisation.slug}/finance`;
  const budgets = { href: `${base}/budgets`, label: t("fiBudgets") };
  const capex = { href: `${base}/capex`, label: t("fiCapex") };
  // Somebody who only fills in budgets, asks or approves has nothing else here.
  if (!can(ws, "finance.view")) {
    const some = [
      ...(can(ws, "finance.budget") || can(ws, "finance.approve_budget") ? [budgets] : []),
      ...(can(ws, "finance.capex") || can(ws, "finance.approve_capex") ? [capex] : []),
      ...(can(ws, "finance.approve_bills") ? [{ href: `${base}/costs`, label: t("fiBills") }] : []),
      ...(can(ws, "finance.count_till") ? [{ href: `${base}/count`, label: t("fiCount") }] : []),
      ...(can(ws, "finance.send_bill")
        ? [{ href: `${base}/send-bill`, label: t("fiSendBill") }]
        : []),
    ];
    // One page of its own needs no tabs.
    if (some.length === 1 && /\/(count|send-bill|costs)$/.test(some[0].href)) return null;
    return <SectionTabList tabs={some.length ? some : [budgets]} label={t("financeLabel")} />;
  }
  const tabs: SectionTab[] = [
    { href: base, label: t("fiStart"), exact: true },
    { href: `${base}/profit-and-loss`, label: t("fiProfit"), also: [`${base}/gross-profit`] },
    budgets,
    // The cash flow for those who may open it (its page sends the others on), the bills for everybody else.
    can(ws, "finance.cash")
      ? {
          href: `${base}/cash-flow`,
          label: t("fiCosts"),
          also: [
            `${base}/costs`,
            `${base}/daily-close`,
            `${base}/count`,
            `${base}/send-bill`,
            `${base}/money-held`,
          ],
        }
      : {
          href: `${base}/costs`,
          label: t("fiCosts"),
          also: [`${base}/daily-close`, `${base}/count`, `${base}/send-bill`, `${base}/money-held`],
        },
    capex,
    { href: `${base}/key-figures`, label: t("fiKey") },
    {
      href: can(ws, "finance.manage") ? `${base}/setup` : `${base}/sales`,
      label: t("fiSetup"),
      also: [`${base}/sales`, `${base}/import`],
    },
  ];
  return <SectionTabList tabs={tabs} label={t("financeLabel")} />;
}

/** Tabs for "Audits": audits, corrective actions and (managers) templates. */
export async function AuditsTabs({ ws }: { ws: Workspace }) {
  const t = await getTranslations("app.sectionTabs");
  const base = `/app/${ws.organisation.slug}/audits`;
  const tabs: SectionTab[] = [
    { href: base, label: t("auAudits"), exact: true },
    { href: `${base}/actions`, label: t("auActions") },
  ];
  if (can(ws, "audits.manage")) tabs.push({ href: `${base}/templates`, label: t("auTemplates") });
  return <SectionTabList tabs={tabs} label={t("auditsLabel")} />;
}

/** Tabs for "Stock": levels, waste, deliveries, stocktakes and (managers) the order list and suppliers. */
export async function StockTabs({ ws }: { ws: Workspace }) {
  const t = await getTranslations("app.sectionTabs");
  const base = `/app/${ws.organisation.slug}/stock`;
  const tabs: SectionTab[] = [
    { href: base, label: t("stItems"), exact: true },
    { href: `${base}/waste`, label: t("stWaste") },
    { href: `${base}/deliveries`, label: t("stDeliveries") },
    { href: `${base}/stocktakes`, label: t("stStocktakes") },
  ];
  if (can(ws, "stock.manage")) {
    tabs.push({ href: `${base}/order`, label: t("stOrder") });
    tabs.push({ href: `${base}/suppliers`, label: t("stSuppliers") });
  }
  return <SectionTabList tabs={tabs} label={t("stockLabel")} />;
}

/** New website enquiries at the current property; 0 when they cannot be counted. */
async function newEnquiries(ws: Workspace): Promise<number> {
  const [{ current }, supabase] = await Promise.all([getCurrentProperty(ws), createClient()]);
  if (!current) return 0;
  const { count } = await supabase
    .from("ev_enquiries")
    .select("id", { count: "exact", head: true })
    .eq("organisation_id", ws.organisation.id)
    .eq("location_id", current.id)
    .eq("status", "new");
  return count ?? 0;
}

/** Tabs for "Events": bookings, the calendar, my event tasks and (managers) enquiries and rooms. */
export async function EventsTabs({ ws }: { ws: Workspace }) {
  const t = await getTranslations("app.sectionTabs");
  const base = `/app/${ws.organisation.slug}/events`;
  const tabs: SectionTab[] = [{ href: base, label: t("evEvents"), exact: true }];
  // People who only read shared sheets have no calendar (the page sends them to their list).
  if (EVENTS_CALENDAR.some((p) => can(ws, p)))
    tabs.push({ href: `${base}/calendar`, label: t("evCalendar") });
  if (can(ws, "events.manage") || can(ws, "events.invoices")) {
    const count = await newEnquiries(ws);
    tabs.push({
      href: `${base}/enquiries`,
      label: t("evEnquiries"),
      count,
      countLabel: t("evEnquiriesNew", { count }),
    });
  }
  if (can(ws, "events.invoices")) tabs.push({ href: `${base}/invoices`, label: t("evInvoices") });
  tabs.push({ href: `${base}/tasks`, label: t("evTasks") });
  if (can(ws, "events.manage")) {
    tabs.push({ href: `${base}/rooms`, label: t("evRooms") });
    tabs.push({ href: `${base}/settings`, label: t("evSettings") });
  }
  return <SectionTabList tabs={tabs} label={t("eventsLabel")} />;
}

export async function AssistantTabs({ ws }: { ws: Workspace }) {
  const t = await getTranslations("app.sectionTabs");
  const base = `/app/${ws.organisation.slug}/assistant`;
  const tabs: SectionTab[] = [];
  if (can(ws, "assistant.ask")) tabs.push({ href: base, label: t("aiSops"), exact: true });
  if (can(ws, "assistant.copilot")) tabs.push({ href: `${base}/copilot`, label: t("aiCopilot") });
  if (can(ws, "assistant.manage")) {
    tabs.push({ href: `${base}/log`, label: t("aiLog") });
    tabs.push({ href: `${base}/settings`, label: t("aiSettings") });
  }
  return <SectionTabList tabs={tabs} label={t("assistantLabel")} />;
}
