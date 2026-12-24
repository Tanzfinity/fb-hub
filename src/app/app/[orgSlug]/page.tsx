import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { Alert, Skeleton } from "@/components/ui/feedback";
import { homeFor, loadHomeDepartments, pickHomeDepartment } from "@/core/home";
import { getWorkspace, type Workspace } from "@/core/tenancy";
import { getPropertyScope } from "@/core/properties";
import { londonToday } from "@/core/time";
import { editableLayout } from "@/core/workspace-customise";
import { getPreference, getTemplate, layoutFor } from "@/core/workspace-prefs";
import { cn } from "@/lib/utils";
import { NeedsFromPage } from "@/components/app-shell/needs-from-page";
import { PageHeader } from "@/components/app-shell/page-header";
import { buttonVariants } from "@/components/ui/button";
import { StaffHome } from "@/components/staff-home/staff-home";
import { CustomiseBoard } from "@/components/workspace/customise-board";
import { cardNames, customiseLabels } from "@/components/workspace/customise-labels";
import { timeZone } from "@/i18n/request";
import { DASHBOARD_CARDS, type DashCtx } from "./_dashboard/registry";
import { parseMonth } from "./_dashboard/format";
import {
  DASHBOARD_DEFAULT_WIDE,
  phoneOrderFor,
  showsPropertyWideNote,
  SKELETON,
} from "./_dashboard/layout";
import { OverviewGrid } from "./_dashboard/grid";
import { DepartmentHome, preloadFirstPanel } from "./departments/_lib/department-home";
import { YourAreas } from "./_dashboard/your-areas";
import { OpenItemsStatus } from "./_dashboard/open-items";
import { ManagerPhoneToday } from "./_dashboard/phone-today";

/** The cards that show the Action Centre's items. */
const ITEM_CARDS: ReadonlySet<string> = new Set(["assistant", "priorities", "needs_you_now"]);

function dayPeriod(date: Date): "morning" | "afternoon" | "evening" {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone }).format(date),
  );
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

/** The staff home under its greeting. */
async function StaffLanding({ ws }: { ws: Workspace }) {
  const t = await getTranslations("app.dashboard");
  const firstName = (ws.user.fullName ?? "").split(" ")[0] || ws.user.email || "";
  const greeting = (
    <div className="flex flex-col gap-1">
      <p className="eyebrow">{ws.organisation.name}</p>
      <h1 className="text-4xl">
        <span className="font-light">
          {t("greetingLead", { period: t(`periods.${dayPeriod(new Date())}`) })}
        </span>{" "}
        <span className="font-extrabold">{firstName}</span>
      </h1>
    </div>
  );
  return (
    <>
      <Suspense fallback={null}>
        <NeedsFromPage ws={ws} />
      </Suspense>
      <StaffHome ws={ws} greeting={greeting} />
    </>
  );
}

/** The person's departments could not be read: say so and offer another try. */
async function HomeLoadFailed({ ws }: { ws: Workspace }) {
  const t = await getTranslations("departmentNav");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("home")} />
      <Alert tone="warning" title={t("loadFailedTitle")}>
        <p>{t("loadFailedBody")}</p>
        {/* A plain link: a full page load, so nothing kept from the failed one is reused. */}
        <a
          href={`/app/${ws.organisation.slug}`}
          className={cn(buttonVariants({ variant: "secondary" }), "mt-3")}
        >
          {t("retry")}
        </a>
      </Alert>
    </div>
  );
}

export default async function DashboardPage({ params, searchParams }: PageProps<"/app/[orgSlug]">) {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  const home = homeFor(workspace);

  // Staff (workspace level "staff", from permissions and assignments) get their own
  // phone-first home built from cards rather than the manager overview.
  if (home === "staff") return <StaffLanding ws={workspace} />;

  // Someone who runs departments and nothing wider lands on their department (core/home-rule.ts).
  // None of the Overview's reads below run for them.
  if (home === "department") {
    preloadFirstPanel(workspace);
    const [loaded, { dept: requested }] = await Promise.all([
      loadHomeDepartments(workspace),
      searchParams,
    ]);
    if (!loaded.ok) return <HomeLoadFailed ws={workspace} />;
    const dept = pickHomeDepartment(loaded.departments, loaded.mainId, requested);
    // Their only department was archived a moment ago: the staff home, never the Overview.
    if (!dept) return <StaffLanding ws={workspace} />;
    return <DepartmentHome ws={workspace} dept={dept} departments={loaded.departments} atHome />;
  }

  const t = await getTranslations("app.dashboard");
  const [scope, sp, template, pref] = await Promise.all([
    getPropertyScope(workspace),
    searchParams,
    getTemplate(workspace, "dashboard"),
    getPreference(workspace, "dashboard"),
  ]);
  const today = londonToday();
  const query: Record<string, string> = {};
  for (const [k, v] of Object.entries(sp)) if (k !== "month" && typeof v === "string") query[k] = v;
  const ctx: DashCtx = { ws: workspace, scope, today, month: parseMonth(sp.month, today), query };
  // Only cards the person's modules and permissions allow; their layout (or the business's
  // template) can then hide or reorder them. The greeting band always stays, first.
  const allowed = DASHBOARD_CARDS.filter((c) => c.visible(ctx));
  const header = allowed.filter((c) => c.key === "header");
  const custom = allowed.filter((c) => c.key !== "header");
  const shown = layoutFor(custom, template, pref);
  ctx.heroAssistant = shown.some((c) => c.key === "assistant");
  const phoneOrder = phoneOrderFor(
    shown.map((c) => c.key),
    template,
    pref,
  );
  // Phones (manager phone board MP1, owner approved 18/12/2026): only the greeting from the grid,
  // then the fixed, minimal Today screen. An empty phone list hides every other card below
  // 768 px; from 768 px nothing changes.
  const phoneCards: string[] = [];
  // The person's own arrangement (they saved an order) applies on every screen, with sizes.
  const ownOrder = !!pref?.order?.length;
  const wide = pref?.wide ?? [...DASHBOARD_DEFAULT_WIDE];
  const propertyNote = showsPropertyWideNote(workspace.workspaceLevel);
  const tc = await getTranslations("workspaceCustomise");
  const [labels, names] = await Promise.all([
    customiseLabels(tc("boardNote"), { sizes: true }),
    cardNames(
      "dashboardCards",
      custom.map((c) => c.key),
    ),
  ]);

  return (
    <CustomiseBoard
      orgSlug={workspace.organisation.slug}
      surface="dashboard"
      cards={editableLayout(custom, template, pref, [], { defaultWide: DASHBOARD_DEFAULT_WIDE })}
      names={names}
      labels={labels}
      placement="bottom"
      openClassName="max-md:hidden"
      sizes={{ fixed: ["header"] }}
    >
      <Suspense fallback={null}>
        <NeedsFromPage ws={workspace} />
      </Suspense>
      {/* Phones always show "Needs you now"; larger screens only with one of these cards. */}
      <OpenItemsStatus
        ctx={ctx}
        className={shown.some((c) => ITEM_CARDS.has(c.key)) ? undefined : "md:hidden"}
      />
      <OverviewGrid
        cards={[...header, ...shown]}
        phoneOrder={phoneOrder}
        phoneCards={phoneCards}
        desktopOrder={ownOrder ? shown.map((c) => c.key) : null}
        wide={wide}
        areas={
          <Suspense fallback={null}>
            <YourAreas ctx={ctx} />
          </Suspense>
        }
        render={(card) => {
          const body = (
            <Suspense
              fallback={<Skeleton className={cn("w-full rounded-lg", SKELETON[card.key])} />}
            >
              <card.Card ctx={ctx} />
            </Suspense>
          );
          // Review M3: under the greeting, a department-level person is told the figures
          // below are property-wide.
          if (card.key !== "header") return body;
          return (
            <div className="flex flex-col gap-5 md:gap-6">
              {body}
              {/* On larger screens the header's landscape scene runs behind this note, so it
                  sits on a solid card: the info tint alone is see-through. */}
              {propertyNote ? (
                <div data-property-note className="bg-surface rounded-md">
                  <Alert tone="info" live={false} title={t("propertyWide.title")}>
                    {t("propertyWide.body")}
                  </Alert>
                </div>
              ) : null}
            </div>
          );
        }}
      />
      <div className="pt-5 md:hidden print:hidden">
        <Suspense fallback={<Skeleton className="h-96 w-full rounded-lg" />}>
          <ManagerPhoneToday ctx={ctx} />
        </Suspense>
      </div>
    </CustomiseBoard>
  );
}
