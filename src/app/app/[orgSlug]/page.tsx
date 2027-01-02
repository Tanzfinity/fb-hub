import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import { homeFor, loadHomeDepartments, pickHomeDepartment } from "@/core/home";
import { getWorkspace, type Workspace } from "@/core/tenancy";
import { getPropertyScope } from "@/core/properties";
import { londonToday } from "@/core/time";
import { cn } from "@/lib/utils";
import { NeedsFromPage } from "@/components/app-shell/needs-from-page";
import { PageHelp } from "@/components/help/page-help";
import { PageHeader } from "@/components/app-shell/page-header";
import { buttonVariants } from "@/components/ui/button";
import { homeNoticeIn } from "@/modules/finance/links";
import { StaffHome } from "@/components/staff-home/staff-home";
import type { DashCtx } from "./_dashboard/registry";
import { dayPeriod } from "./_home/band";
import { Home } from "./_home/home";
import { parseMonth } from "./_dashboard/format";
import { DepartmentHome, preloadFirstPanel } from "./departments/_lib/department-home";

/** The staff home under its greeting. */
async function StaffLanding({ ws }: { ws: Workspace }) {
  const t = await getTranslations("app.dashboard");
  const firstName = (ws.user.fullName ?? "").split(" ")[0] || ws.user.email || "";
  const greeting = (
    <div className="relative flex flex-col gap-1">
      <p className="eyebrow pr-14">{ws.organisation.name}</p>
      <h1 className="text-4xl">
        <span className="font-light">
          {t("greetingLead", { period: t(`periods.${dayPeriod(new Date())}`) })}
        </span>{" "}
        <span className="font-extrabold">{firstName}</span>
      </h1>
      {/* At the top right, over no text, so the greeting keeps its line breaks on a phone. The
          guide for this address is written for managers on a computer. */}
      <div className="absolute -top-3.5 right-0 flex">
        <PageHelp guide="your-first-shift" />
      </div>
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

type Props = PageProps<"/app/[orgSlug]">;

export default async function DashboardPage(props: Props) {
  const notice = homeNoticeIn((await props.searchParams).notice);
  const home = await homePage(props);
  if (!notice) return home;
  const t = await getTranslations("finance.links.notice");
  return (
    <>
      <Alert tone="warning" className="mb-6">
        {t(notice)}
      </Alert>
      {home}
    </>
  );
}

async function homePage({ params, searchParams }: Props) {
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

  const [scope, sp] = await Promise.all([getPropertyScope(workspace), searchParams]);
  const today = londonToday();
  const query: Record<string, string> = {};
  for (const [k, v] of Object.entries(sp))
    if (k !== "month" && k !== "notice" && typeof v === "string") query[k] = v;
  const ctx: DashCtx = { ws: workspace, scope, today, month: parseMonth(sp.month, today), query };
  return <Home ctx={ctx} />;
}
