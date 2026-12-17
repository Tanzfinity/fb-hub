import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { CircleAlert, MessagesSquare, PenLine } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { HeroCard } from "@/components/ui/hero-card";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { SectionHeading } from "@/components/ui/section-heading";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { allLoaded, cappedTotal, urgentFigure } from "@/core/hero-figures";
import { formatDateTime, formatLongDate } from "@/core/time";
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
      supabase.from("locations").select("id, name").eq("organisation_id", ws.organisation.id),
      listPeople(ws),
    ]);
  const site = new Map((locations ?? []).map((l) => [l.id, l.name]));
  const open = openRes.data ?? [];
  // A failed read must not show "0 open issues".
  const heroShown = allLoaded([openRes]);
  const urgent = urgentFigure(open, OPEN_LIMIT);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={[formatLongDate(new Date()), current?.name].filter(Boolean).join(" · ")}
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

      {heroShown ? (
        <HeroCard
          title={t("hero.title")}
          value={cappedTotal({ open: open.length }, { open: OPEN_LIMIT })}
          pill={urgent ? { label: t("hero.urgent", { count: urgent }), tone: "danger" } : undefined}
          zeroNote={t("noOpenIssues")}
          href="#open-issues"
          linkLabel={t("hero.link")}
        />
      ) : null}

      <section
        id="open-issues"
        aria-labelledby="open-issues-title"
        className="flex scroll-mt-24 flex-col gap-3"
      >
        <SectionHeading
          id="open-issues-title"
          icon={CircleAlert}
          title={t("openIssues")}
          description={t("openIssuesDescription")}
        />
        {/* A failed read never says "No open issues". */}
        {openRes.error ? (
          <Alert tone="danger">{t("openIssuesError")}</Alert>
        ) : !open.length ? (
          <p className="text-muted-foreground text-sm">{t("noOpenIssues")}</p>
        ) : (
          <ListRows>
            {open.map((item) => {
              const severity = item.severity as keyof typeof SEVERITY_TONE;
              return (
                <ListRow
                  key={item.id}
                  href={`${base}/${item.handover_id}`}
                  icon={CircleAlert}
                  tone={SEVERITY_TONE[severity]}
                  title={item.body}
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
            })}
          </ListRows>
        )}
      </section>

      <section aria-labelledby="recent-title" className="flex flex-col gap-3">
        <SectionHeading id="recent-title" icon={MessagesSquare} title={t("recent")} />
        {handoversError ? (
          <Alert tone="danger">{t("recentError")}</Alert>
        ) : !handovers?.length ? (
          <EmptyState
            icon={MessagesSquare}
            title={t("none")}
            body={t("noneBody")}
            action={
              can(ws, "handovers.write") ? (
                <Button asChild>
                  <Link href={`${base}/new`}>
                    <PenLine aria-hidden />
                    {t("write")}
                  </Link>
                </Button>
              ) : null
            }
          />
        ) : (
          <ListRows>
            {handovers.map((h) => (
              <ListRow
                key={h.id}
                href={`${base}/${h.id}`}
                icon={MessagesSquare}
                tone={h.acknowledged_at ? "accent" : "warning"}
                title={`${h.shift_label} · ${site.get(h.location_id) ?? ""}`}
                meta={`${displayName(people, h.author_id)} · ${formatDateTime(h.submitted_at)}${
                  h.notes ? ` · ${h.notes}` : ""
                }`}
                trailing={
                  <Badge tone={h.acknowledged_at ? "success" : "warning"}>
                    {h.acknowledged_at ? t("acknowledgedBadge") : t("awaiting")}
                  </Badge>
                }
              />
            ))}
          </ListRows>
        )}
      </section>
    </div>
  );
}
