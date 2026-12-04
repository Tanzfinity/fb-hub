import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { ChevronRight, MessagesSquare, PenLine } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { IncidentTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { getCurrentProperty } from "@/core/properties";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("handovers");
  return { title: t("title") };
}

const SEVERITY_TONE = { normal: "neutral", important: "warning", urgent: "danger" } as const;

export default async function HandoversPage({ params }: PageProps<"/app/[orgSlug]/handovers">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "handovers");
  const t = await getTranslations("handovers");
  const base = `/app/${ws.organisation.slug}/handovers`;

  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);
  const [{ data: handovers }, { data: allOpenItems }, { data: locations }, people] =
    await Promise.all([
      supabase
        .from("handovers")
        .select("id, location_id, shift_label, notes, author_id, submitted_at, acknowledged_at")
        .eq("organisation_id", ws.organisation.id)
        .in("location_id", current ? [current.id] : [])
        .order("submitted_at", { ascending: false })
        .limit(30),
      supabase
        .from("handover_items")
        .select("id, handover_id, kind, body, severity, created_at, converted_task_id")
        .eq("organisation_id", ws.organisation.id)
        .eq("status", "open")
        .order("created_at", { ascending: false })
        .limit(300),
      supabase.from("locations").select("id, name").eq("organisation_id", ws.organisation.id),
      listPeople(ws),
    ]);
  const site = new Map((locations ?? []).map((l) => [l.id, l.name]));
  // Open issues belong to a handover: keep those from the selected property's
  // handovers (looked up by the open items' own handovers, however old).
  const itemHandoverIds = [...new Set((allOpenItems ?? []).map((i) => i.handover_id))];
  const { data: here } =
    current && itemHandoverIds.length
      ? await supabase
          .from("handovers")
          .select("id")
          .eq("location_id", current.id)
          .in("id", itemHandoverIds)
      : { data: [] as { id: string }[] };
  const hereIds = new Set((here ?? []).map((h) => h.id));
  const openItems = (allOpenItems ?? []).filter((i) => hereIds.has(i.handover_id)).slice(0, 50);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={ws.organisation.name}
        title={t("title")}
        description={t("description")}
        actions={
          can(ws, "handovers.write") ? (
            <Button asChild>
              <Link href={`${base}/new`}>
                <PenLine aria-hidden />
                {t("write")}
              </Link>
            </Button>
          ) : undefined
        }
      />
      <IncidentTabs ws={ws} />

      <Card>
        <CardHeader>
          <CardTitle>{t("openIssues")}</CardTitle>
          <CardDescription>{t("openIssuesDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          {!openItems?.length ? (
            <p className="text-muted-foreground text-sm">{t("noOpenIssues")}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {openItems.map((item) => (
                <li key={item.id}>
                  <Link
                    href={`${base}/${item.handover_id}`}
                    className="border-border bg-background hover:bg-surface-muted flex items-center gap-3 rounded-md border p-3"
                  >
                    <Badge tone={SEVERITY_TONE[item.severity as keyof typeof SEVERITY_TONE]}>
                      {t(`kinds.${item.kind}`)}
                    </Badge>
                    <span className="min-w-0 flex-1 truncate text-sm">{item.body}</span>
                    {item.converted_task_id ? <Badge tone="info">{t("taskCreated")}</Badge> : null}
                    <span className="text-muted-foreground hidden text-xs sm:inline">
                      {formatDateTime(item.created_at)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("recent")}</CardTitle>
        </CardHeader>
        <CardContent>
          {!handovers?.length ? (
            <EmptyState icon={MessagesSquare} title={t("none")} body={t("noneBody")} />
          ) : (
            <ul className="divide-border flex flex-col divide-y">
              {handovers.map((h) => (
                <li key={h.id}>
                  <Link
                    href={`${base}/${h.id}`}
                    className="hover:bg-background -mx-3 flex items-center gap-3 rounded-md px-3 py-3"
                  >
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="font-semibold">
                        {h.shift_label} · {site.get(h.location_id)}
                      </span>
                      <span className="text-muted-foreground truncate text-sm">
                        {displayName(people, h.author_id)} · {formatDateTime(h.submitted_at)}
                        {h.notes ? ` · ${h.notes}` : ""}
                      </span>
                    </span>
                    <Badge tone={h.acknowledged_at ? "success" : "warning"}>
                      {h.acknowledged_at ? t("acknowledgedBadge") : t("awaiting")}
                    </Badge>
                    <ChevronRight className="text-muted-foreground size-4" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
