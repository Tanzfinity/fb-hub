import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { CalendarDays } from "lucide-react";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/app-shell/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatLongDate } from "@/core/time";
import { WorkingToday } from "@/modules/rota/components/working-today";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("rota.todayPage");
  return { title: t("title") };
}

/**
 * Rota today (manager phone board MP3, owner approved 18/12/2026): who is in, late, on a break,
 * starting later, on leave or finished at the selected property, with open shifts listed as
 * gaps, and a link to the full rota. It is the manager phone's Rota tab; it reuses the
 * "Working today" card (the same reads, under RLS), so it shows nobody a manager could not see
 * on the rota itself. Staff keep their own page (/rota/me).
 */
export default async function RotaTodayPage({ params }: PageProps<"/app/[orgSlug]/rota/today">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "rota");
  // Without the team rota, the Rota tab still opens their own shifts.
  if (!can(ws, "rota.view")) redirect(`/app/${ws.organisation.slug}/rota/me`);
  const t = await getTranslations("rota.todayPage");
  const base = `/app/${ws.organisation.slug}`;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <PageHeader kicker={formatLongDate(new Date())} title={t("title")} />
      <Suspense fallback={<Skeleton className="h-72 w-full rounded-lg" />}>
        <WorkingToday ws={ws} />
      </Suspense>
      <Link
        href={`${base}/rota`}
        className={cn(buttonVariants({ variant: "secondary", size: "lg" }), "w-full")}
      >
        <CalendarDays aria-hidden />
        {t("openFull")}
      </Link>
    </div>
  );
}
