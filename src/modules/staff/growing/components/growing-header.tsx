import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { WorkforceTabs } from "@/components/app-shell/section-tabs";
import { LinkTabs } from "@/components/ui/link-tabs";
import { can, type Workspace } from "@/core/tenancy";

/** The top of the three pages of "Goals and reviews". Successors is HR's own. */
export async function GrowingHeader({
  ws,
  page,
}: {
  ws: Workspace;
  page: "goals" | "paths" | "successors";
}) {
  const t = await getTranslations("hr.growing");
  const base = `/app/${ws.organisation.slug}/staff/goals`;
  const tabs = [
    { href: base, label: t("titles.goals"), active: page === "goals" },
    ...(can(ws, "staff.reviews")
      ? [{ href: `${base}/paths`, label: t("titles.paths"), active: page === "paths" }]
      : []),
    ...(can(ws, "hr.view")
      ? [
          {
            href: `${base}/successors`,
            label: t("titles.successors"),
            active: page === "successors",
          },
        ]
      : []),
  ];
  return (
    <>
      <PageHeader title={t(`titles.${page}`)} description={t(`descriptions.${page}`)} />
      <WorkforceTabs ws={ws} />
      {tabs.length > 1 ? <LinkTabs label={t("pagesLabel")} className="-mt-3" tabs={tabs} /> : null}
    </>
  );
}
