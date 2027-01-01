import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { MessagesSquare, PenLine } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { displayName, listPeople } from "@/core/people";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { cappedTotal } from "@/core/hero-figures";
import { formatDateTime } from "@/core/time";
import { getCurrentProperty } from "@/core/properties";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("handovers");
  return { title: t("title") };
}

const SEVERITY_TONE = { normal: "neutral", important: "warning", urgent: "danger" } as const;
/** The open-issues query stops at this many; the hero then reads "50+". */
const OPEN_LIMIT = 50;

export default async function HandoversPage({ params }: PageProps<"/app/[orgSlug]/handovers">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "handovers");
  const t = await getTranslations("handovers");
  const base = `/app/${ws.organisation.slug}/handovers`;

  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);
  const [{ data: handovers, error: handoversError }, openRes, { data: locations }, people] =
    await Promise.all([
      supabase
        .from("handovers")
        .select("id, location_id, shift_label, notes, author_id, submitted_at, acknowledged_at")
        .eq("organisation_id", ws.organisation.id)
        .in("location_id", current ? [current.id] : [])
        .order("submitted_at", { ascending: false })
        .limit(30),
      // Open issues belong to a handover: keep those from the selected
      // property's handovers (however old), newest 50.
      current
        ? supabase
            .from("handover_items")
            .select(
              "id, handover_id, kind, body, severity, created_at, converted_task_id, handovers!inner(location_id)",
            )
            .eq("organisation_id", ws.organisation.id)
            .eq("status", "open")
            .eq("handovers.location_id", current.id)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .limit(OPEN_LIMIT)
        : // No property chosen: nothing to load, so nothing failed.
          Promise.resolve({ data: [], error: null }),
      loaded(
        supabase.from("locations").select("id, name").eq("organisation_id", ws.organisation.id),
      ),
      listPeople(ws),
    ]);
  const site = new Map((locations ?? []).map((l) => [l.id, l.name]));
  const open = openRes.data ?? [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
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

      <ListRows
        id="open-issues"
        title={t("openIssues")}
        // The query stops at a limit: "50+", and no number when the read failed.
        count={openRes.error ? undefined : cappedTotal({ open: open.length }, { open: OPEN_LIMIT })}
        className="scroll-mt-24"
      >
        {/* A failed read never says "No open issues". */}
        {openRes.error ? (
          <Alert tone="danger" className="m-4">
            {t("openIssuesError")}
          </Alert>
        ) : !open.length ? (
          <EmptyState title={t("noOpenIssues")} body={t("openIssuesDescription")} />
        ) : (
          open.map((item) => {
            const severity = item.severity as keyof typeof SEVERITY_TONE;
            return (
              <ListRow
                key={item.id}
                href={`${base}/${item.handover_id}`}
                tone={SEVERITY_TONE[severity]}
                title={item.body}
                fullTitle
                phoneFit
                meta={[
                  t(`severities.${severity}`),
                  t(`kinds.${item.kind}`),
                  formatDateTime(item.created_at),
                ].join(" · ")}
                trailing={
                  item.converted_task_id ? <Badge tone="info">{t("taskCreated")}</Badge> : null
                }
              />
            );
          })
        )}
      </ListRows>

      <ListRows title={t("recent")} count={handovers?.length} tone="mauve">
        {handoversError ? (
          <Alert tone="danger" className="m-4">
            {t("recentError")}
          </Alert>
        ) : !handovers?.length ? (
          <EmptyState icon={MessagesSquare} title={t("none")} body={t("noneBody")} />
        ) : (
          handovers.map((h) => (
            <ListRow
              key={h.id}
              href={`${base}/${h.id}`}
              tone={h.acknowledged_at ? "accent" : "warning"}
              title={`${h.shift_label} · ${site.get(h.location_id) ?? ""}`}
              fullTitle
              phoneFit
              meta={`${displayName(people, h.author_id)} · ${formatDateTime(h.submitted_at)}${
                h.notes ? ` · ${h.notes}` : ""
              }`}
              trailing={
                <Badge tone={h.acknowledged_at ? "success" : "warning"}>
                  {h.acknowledged_at ? t("acknowledgedBadge") : t("awaiting")}
                </Badge>
              }
            />
          ))
        )}
      </ListRows>
    </div>
  );
}
