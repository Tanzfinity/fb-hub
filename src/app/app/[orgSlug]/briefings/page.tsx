import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { CheckCircle2, ChevronRight, Megaphone, PenLine } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { addDays, formatDate, londonToday } from "@/core/time";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("briefings");
  return { title: t("title") };
}

export default async function BriefingsPage({ params }: PageProps<"/app/[orgSlug]/briefings">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "briefings");
  const t = await getTranslations("briefings");
  const base = `/app/${ws.organisation.slug}/briefings`;
  const publisher = can(ws, "briefings.publish");
  const today = londonToday();

  const supabase = await createClient();
  const [{ data: briefings }, { data: mine }, { data: locations }] = await Promise.all([
    supabase
      .from("briefings")
      .select("id, location_id, briefing_date, title, requires_ack, archived_at")
      .eq("organisation_id", ws.organisation.id)
      .is("archived_at", null)
      .gte("briefing_date", addDays(today, -14))
      .order("briefing_date", { ascending: false })
      .order("published_at", { ascending: false })
      .limit(60),
    supabase
      .from("briefing_acknowledgements")
      .select("briefing_id")
      .eq("organisation_id", ws.organisation.id)
      .eq("user_id", ws.user.id)
      // Newest first, so the 1,000-row cap never drops recent confirmations.
      .order("acknowledged_at", { ascending: false })
      .limit(500),
    supabase.from("locations").select("id, name").eq("organisation_id", ws.organisation.id),
  ]);
  const read = new Set((mine ?? []).map((a) => a.briefing_id));
  const site = new Map((locations ?? []).map((l) => [l.id, l.name]));
  const groups = [
    { key: "upcoming", items: (briefings ?? []).filter((b) => b.briefing_date > today) },
    { key: "today", items: (briefings ?? []).filter((b) => b.briefing_date === today) },
    { key: "earlier", items: (briefings ?? []).filter((b) => b.briefing_date < today) },
  ].filter((g) => g.items.length > 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={ws.organisation.name}
        title={t("title")}
        description={publisher ? t("descriptionManager") : t("descriptionStaff")}
        actions={
          publisher ? (
            <Button asChild>
              <Link href={`${base}/new`}>
                <PenLine aria-hidden />
                {t("publish")}
              </Link>
            </Button>
          ) : undefined
        }
      />
      {groups.length === 0 ? (
        <EmptyState icon={Megaphone} title={t("none")} body={t("noneBody")} />
      ) : (
        groups.map((g) => (
          <Card key={g.key}>
            <CardHeader>
              <CardTitle>{t(`groups.${g.key}`)}</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <ul className="divide-border divide-y">
                {g.items.map((b) => (
                  <li key={b.id}>
                    <Link
                      href={`${base}/${b.id}`}
                      className="hover:bg-surface-muted flex items-center gap-3 px-4 py-3 sm:px-6"
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="truncate font-semibold">{b.title}</span>
                        <span className="text-muted-foreground text-xs">
                          {formatDate(b.briefing_date)} ·{" "}
                          {b.location_id ? site.get(b.location_id) : t("everyProperty")}
                        </span>
                      </div>
                      {b.requires_ack ? (
                        read.has(b.id) ? (
                          <Badge tone="success">
                            <CheckCircle2 aria-hidden />
                            {t("read")}
                          </Badge>
                        ) : (
                          <Badge tone="warning">{t("unread")}</Badge>
                        )
                      ) : null}
                      <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
