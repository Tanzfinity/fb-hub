import { getTranslations } from "next-intl/server";
import { can, type Workspace } from "@/core/tenancy";
import { SectionTabList, type SectionTab } from "./section-tab-list";

/** Tabs for "Tasks & Workflows": tasks, today's checklists and the Action Centre. */
export async function WorkflowTabs({ ws }: { ws: Workspace }) {
  const t = await getTranslations("app.sectionTabs");
  const base = `/app/${ws.organisation.slug}`;
  const tabs: SectionTab[] = [];
  if (ws.enabledModules.has("tasks")) tabs.push({ href: `${base}/tasks`, label: t("tasks") });
  if (ws.enabledModules.has("daily_operations"))
    tabs.push({ href: `${base}/checklists`, label: t("checklists") });
  tabs.push({ href: `${base}/actions`, label: t("actionCentre") });
  return <SectionTabList tabs={tabs} label={t("workflowsLabel")} />;
}

/** Tabs for "Workforce": people, skills and onboarding steps. */
export async function WorkforceTabs({ ws }: { ws: Workspace }) {
  const t = await getTranslations("app.sectionTabs");
  const base = `/app/${ws.organisation.slug}`;
  const tabs: SectionTab[] = [];
  if (ws.enabledModules.has("staff")) {
    tabs.push({ href: `${base}/staff`, label: t("people"), exact: true });
    tabs.push({ href: `${base}/staff/skills`, label: t("skills") });
    if (can(ws, "staff.manage"))
      tabs.push({ href: `${base}/staff/onboarding`, label: t("onboarding") });
  }
  return <SectionTabList tabs={tabs} label={t("workforceLabel")} />;
}

/** Tabs for "Incidents & Handovers": the issue register and shift handovers. */
export async function IncidentTabs({ ws }: { ws: Workspace }) {
  const t = await getTranslations("app.sectionTabs");
  const base = `/app/${ws.organisation.slug}`;
  const tabs: SectionTab[] = [];
  if (ws.enabledModules.has("incidents")) tabs.push({ href: `${base}/issues`, label: t("issues") });
  if (ws.enabledModules.has("handovers"))
    tabs.push({ href: `${base}/handovers`, label: t("handovers") });
  return <SectionTabList tabs={tabs} label={t("incidentsLabel")} />;
}
