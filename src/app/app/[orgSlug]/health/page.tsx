import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { homeFor } from "@/core/home-rule";
import { getPropertyScope } from "@/core/properties";
import { getWorkspace } from "@/core/tenancy";
import { loadHealth } from "../_dashboard/data";
import { healthAreas, HealthByArea, HealthPanel } from "../_dashboard/health-panel";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("app.home.figures"))("health") };
}

/**
 * What Home's "Operational health" figure is made of: the score, and each area's part in it. Only
 * for people whose Home is the Overview: nobody else is offered the score.
 */
export default async function HealthPage({ params }: PageProps<"/app/[orgSlug]/health">) {
  const ws = await getWorkspace((await params).orgSlug);
  if (homeFor(ws) !== "overview" || !healthAreas(ws).length) notFound();
  const [t, scope] = await Promise.all([getTranslations("app.home.figures"), getPropertyScope(ws)]);
  const health = await loadHealth(ws, scope);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("health")} />
      <div className="grid gap-5 lg:grid-cols-2">
        <HealthPanel health={health} />
        <HealthByArea ws={ws} health={health} />
      </div>
    </div>
  );
}
