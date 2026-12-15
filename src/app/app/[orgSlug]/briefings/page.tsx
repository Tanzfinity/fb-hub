import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { CheckCircle2, Megaphone, PenLine } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { HeroCard } from "@/components/ui/hero-card";
import { GlassPanel } from "@/components/ui/glass-panel";
import { GlassRow, GlassRows } from "@/components/ui/glass-row";
import { SeeMoreLink } from "@/components/ui/see-more-link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { SectionHeading } from "@/components/ui/section-heading";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { allLoaded, firstToRead, unreadBriefings } from "@/core/hero-figures";
import { addDays, formatDate, londonToday, formatLongDate } from "@/core/time";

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
  const [briefingsRes, mineRes, { data: locations }] = await Promise.all([
    supabase
      .from("briefings")
      .select("id, location_id, briefing_date, title, requires_ack, archived_at, published_by")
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
  const briefings = briefingsRes.data;
  const read = new Set((mineRes.data ?? []).map((a) => a.briefing_id));
  const site = new Map((locations ?? []).map((l) => [l.id, l.name]));
  const groups = [
    { key: "upcoming", items: (briefings ?? []).filter((b) => b.briefing_date > today) },
    { key: "today", items: (briefings ?? []).filter((b) => b.briefing_date === today) },
    { key: "earlier", items: (briefings ?? []).filter((b) => b.briefing_date < today) },
  ].filter((g) => g.items.length > 0);
  // The groups keep the query's order, so the first unread one is the first on the page.
  // Authors cannot confirm their own briefings, so those are left out (as in the Action Centre).
  const toRead = unreadBriefings(
    groups.flatMap((g) => g.items),
    read,
    ws.user.id,
  );
  // Without both reads the figure would be wrong ("read every briefing", or all unread).
  const heroShown = allLoaded([briefingsRes, mineRes]);
  const first = firstToRead(toRead, today);
  // Without my confirmations, "To read" and "Read" would be guesses: the rows show neither.
  const readKnown = !mineRes.error;
  // "To read": the first three briefings waiting for the person's confirmation (the same rule as
  // the hero). Shown only when both reads loaded, so it never claims "nothing to read" by mistake.
  const shown = toRead.slice(0, 3);
  const panel = heroShown ? (
    <GlassPanel
      kicker={t("panelKicker")}
      title={t("hero.title")}
      count={toRead.length}
      footer={<SeeMoreLink href="#briefings" total={toRead.length} shown={shown.length} />}
    >
      {shown.length === 0 ? (
        <p className="text-sm">{t("hero.none")}</p>
      ) : (
        <GlassRows>
          {shown.map((b) => (
            <GlassRow
              key={b.id}
              href={`${base}/${b.id}`}
              icon={Megaphone}
              title={b.title}
              meta={[
                formatDate(b.briefing_date),
                b.location_id ? site.get(b.location_id) : t("everyProperty"),
              ]
                .filter(Boolean)
                .join(" · ")}
              status={{ label: t("unread"), tone: "warning" }}
            />
          ))}
        </GlassRows>
      )}
    </GlassPanel>
  ) : undefined;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={formatLongDate(new Date())}
        visual={panel}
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
      {heroShown ? (
        <HeroCard
          title={t("hero.title")}
          value={toRead.length}
          note={t("hero.note")}
          zeroNote={t("hero.none")}
          href={first ? `${base}/${first.id}` : "#briefings"}
          linkLabel={first ? t("hero.linkFirst") : t("hero.linkList")}
        />
      ) : null}
      {/* The hero's arrow goes to #briefings, so the anchor wraps the lists and the empty state alike. */}
      <div id="briefings" className="flex scroll-mt-24 flex-col gap-6">
        {briefingsRes.error ? (
          <Alert tone="danger">{t("loadError")}</Alert>
        ) : groups.length === 0 ? (
          <EmptyState icon={Megaphone} title={t("none")} body={t("noneBody")} />
        ) : (
          groups.map((g) => (
            <section key={g.key} aria-labelledby={`group-${g.key}`} className="flex flex-col gap-3">
              <SectionHeading id={`group-${g.key}`} title={t(`groups.${g.key}`)} />
              <ListRows>
                {g.items.map((b) => {
                  // The same rule as the hero: authors cannot confirm their own briefings.
                  const unread = readKnown && toRead.includes(b);
                  return (
                    <ListRow
                      key={b.id}
                      href={`${base}/${b.id}`}
                      icon={Megaphone}
                      tone={unread ? "warning" : "accent"}
                      title={b.title}
                      meta={[
                        formatDate(b.briefing_date),
                        b.location_id ? site.get(b.location_id) : t("everyProperty"),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      trailing={
                        b.requires_ack && readKnown ? (
                          unread ? (
                            <Badge tone="warning">{t("unread")}</Badge>
                          ) : (
                            <Badge tone="success">
                              <CheckCircle2 aria-hidden />
                              {t("read")}
                            </Badge>
                          )
                        ) : null
                      }
                    />
                  );
                })}
              </ListRows>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
