import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { WorkforceTabs } from "@/components/app-shell/section-tabs";
import { LinkTabs } from "@/components/ui/link-tabs";
import { can, type Workspace } from "@/core/tenancy";

/** The top of the HR plan's pages. Every holder of hr.cases has the tab Changes, whether or not there is a change. */
export async function PlanHeader({
  ws,
  page,
}: {
  ws: Workspace;
  page: "trends" | "headcount" | "changes";
}) {
  const t = await getTranslations("hr.plan");
  const base = `/app/${ws.organisation.slug}/staff/hr-plan`;
  const tab = (key: typeof page, href: string) => ({
    href,
    label: t(`tabs.${key}`),
    active: page === key,
  });
  const tabs = [
    ...(can(ws, "hr.view") ? [tab("trends", base), tab("headcount", `${base}/headcount`)] : []),
    ...(can(ws, "hr.cases") ? [tab("changes", `${base}/changes`)] : []),
  ];
  return (
    <>
      <PageHeader title={t(`titles.${page}`)} description={t(`descriptions.${page}`)} />
      <WorkforceTabs ws={ws} />
      {tabs.length > 1 ? <LinkTabs label={t("pagesLabel")} className="-mt-3" tabs={tabs} /> : null}
    </>
  );
}
