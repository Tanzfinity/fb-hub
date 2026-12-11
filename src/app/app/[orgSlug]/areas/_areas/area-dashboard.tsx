import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/feedback";
import { ActionList } from "@/components/action-centre/action-list";
import { NavIcon, type NavItem } from "@/components/app-shell/nav-link";
import type { NavGroupKey } from "@/components/app-shell/nav-model";
import type { Workspace } from "@/core/tenancy";
import { navAreaOf } from "./plan";

/** The person's open Action Centre items for this area, most urgent first. */
export async function AttentionCard({
  ws,
  area,
  locationId,
}: {
  ws: Workspace;
  area: NavGroupKey;
  locationId?: string;
}) {
  const t = await getTranslations("areaDashboard");
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("attentionTitle")}</CardTitle>
        <CardDescription>{t("attentionHint")}</CardDescription>
      </CardHeader>
      <CardContent>
        <Suspense fallback={<Skeleton className="h-28 w-full rounded-lg" />}>
          <ActionList
            ws={ws}
            limit={6}
            locationId={locationId}
            only={(kind) => navAreaOf(kind) === area}
          />
        </Suspense>
      </CardContent>
    </Card>
  );
}

/** One tile per section the person can open (Phase 2 adds a live count to each). */
export async function SectionsCard({ sections }: { sections: NavItem[] }) {
  const t = await getTranslations("areaDashboard");
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("sectionsTitle")}</CardTitle>
        <CardDescription>{t("sectionsHint")}</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {sections.map((s) => (
            <li key={s.href}>
              <Link
                href={s.href}
                className="border-border hover:bg-surface-muted flex min-h-14 items-center gap-3 rounded-lg border px-4 py-3 font-semibold transition-colors"
              >
                <span className="bg-surface-muted text-foreground flex size-9 shrink-0 items-center justify-center rounded-full">
                  <NavIcon name={s.icon} className="size-5" />
                </span>
                <span className="min-w-0">{s.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
