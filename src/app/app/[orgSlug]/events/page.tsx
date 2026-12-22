import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CalendarDays, ChevronRight, PartyPopper, Plus } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { LinkTabs } from "@/components/ui/link-tabs";
import { HeroCard } from "@/components/ui/hero-card";
import { GlassPanel } from "@/components/ui/glass-panel";
import { GlassRow, GlassRows } from "@/components/ui/glass-row";
import { SeeMoreLink } from "@/components/ui/see-more-link";
import { EventsTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { getCurrentProperty } from "@/core/properties";
import { departmentCover } from "@/core/department-kind";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatClock, formatDate, formatLongDate, nowMs } from "@/core/time";
import { eventsWorkspace } from "@/modules/events/access";
import { EventsLimit } from "@/modules/events/components/events-limit";
import { eventHref, isReader, listAccess, type EventListView } from "@/modules/events/reader-view";
import { STATUS_TONE, guestsToCater } from "@/modules/events/constants";
import { EVENT_COLUMNS, loadSpaces, type EventRow, type Space } from "@/modules/events/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("events");
  return { title: t("title") };
}

export default async function EventsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/events">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const signedIn = await getWorkspace(orgSlug);
  requireModule(signedIn, "events");
  const [{ current }, cover] = await Promise.all([
    getCurrentProperty(signedIn),
    departmentCover(signedIn),
  ]);
  // The managing controls belong to those who run events at this property (RLS holds the same rule).
  const { ws, limited } = eventsWorkspace(signedIn, cover, current?.id ?? null);
  const t = await getTranslations("events");
  const base = `/app/${ws.organisation.slug}/events`;
  const manager = can(ws, "events.manage");
  const access = {
    manager,
    sheets: can(ws, "events.sheets"),
    view: can(ws, "events.view"),
    menu: can(ws, "events.menu"),
  };
  // No events permission at all: only function sheets shared with this person (RLS filters the rows).
  const reader = isReader(access);
  // Sheet writers and menu holders see every status (but no organiser details, prices or status
  // controls); everyone else sees confirmed events only.
  const { views, upcomingStatuses, allStatuses, copy } = listAccess(access);
  const view: EventListView = views.includes(sp.view as EventListView)
    ? (sp.view as EventListView)
    : "upcoming";

  const supabase = await createClient();
  const now = nowMs();
  const nowIso = new Date(now).toISOString();
  const since = new Date(now - 180 * 86_400_000).toISOString();

  const [{ data, error }, { spaces }] = await Promise.all([
    fetchAll<EventRow>((from, to) => {
      let q = supabase
        .from("ev_events")
        .select(EVENT_COLUMNS)
        .eq("organisation_id", ws.organisation.id);
      if (current) q = q.eq("location_id", current.id);
      if (view === "upcoming") q = q.gte("ends_at", nowIso).in("status", upcomingStatuses);
      if (view === "enquiries") q = q.gte("ends_at", nowIso).eq("status", "enquiry");
      if (view === "past")
        q = q.lt("ends_at", nowIso).gte("ends_at", since).in("status", ["confirmed", "completed"]);
      if (view === "cancelled") q = q.gte("ends_at", since).eq("status", "cancelled");
      const ascending = view === "upcoming" || view === "enquiries";
      return q
        .order("starts_at", { ascending })
        .order("id")
        .range(from, to) as unknown as PromiseLike<{ data: EventRow[] | null; error: null }>;
    }),
    // Readers cannot read rooms: skip the query and show no room.
    reader
      ? Promise.resolve({ spaces: [] as Space[], failed: false })
      : loadSpaces(supabase, ws.organisation.id, current?.id ?? null),
  ]);
  const events = data ?? [];
  const roomName = new Map(spaces.map((s) => [s.id, s.name]));

  // Group by the London date the event starts.
  const groups: { date: string; events: EventRow[] }[] = [];
  for (const e of events) {
    const date = formatDate(e.starts_at);
    const last = groups[groups.length - 1];
    if (last?.date === date) last.events.push(e);
    else groups.push({ date, events: [e] });
  }

  // The "Next events" panel: the first three upcoming events, already sorted by start.
  const next = events.slice(0, 3);
  const panel =
    view === "upcoming" && !reader && !error ? (
      <GlassPanel
        kicker={t("nextKicker")}
        title={t("nextTitle")}
        count={events.length}
        footer={<SeeMoreLink href="#event-list" total={events.length} shown={next.length} />}
      >
        {next.length === 0 ? (
          <p className="text-sm">{t("hero.none")}</p>
        ) : (
          <GlassRows>
            {next.map((e) => (
              <GlassRow
                key={e.id}
                href={eventHref(base, e.id, reader)}
                icon={CalendarDays}
                title={e.title}
                meta={[
                  `${formatDate(e.starts_at)} ${formatClock(e.starts_at)}`,
                  t("guestsCount", { count: guestsToCater(e) }),
                ].join(" · ")}
              />
            ))}
          </GlassRows>
        )}
      </GlassPanel>
    ) : undefined;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={[formatLongDate(new Date()), current?.name].filter(Boolean).join(" · ")}
        visual={panel}
        title={reader ? t("sharedWithYou.title") : t("title")}
        description={
          reader
            ? t("sharedWithYou.description")
            : copy === "manager"
              ? t("descriptionManager")
              : copy === "all"
                ? t("descriptionAllStatuses")
                : t("description")
        }
        actions={
          manager && current ? (
            <Button asChild>
              <Link href={`${base}/new`}>
                <Plus aria-hidden />
                {t("new")}
              </Link>
            </Button>
          ) : undefined
        }
      />
      {reader ? null : <EventsTabs ws={ws} />}
      {limited ? <EventsLimit failed={cover.failed} /> : null}
      {error ? <Alert tone="danger">{t("loadError")}</Alert> : null}

      {view === "upcoming" && !reader && !error ? (
        <HeroCard
          title={t("hero.title")}
          value={events.length}
          note={
            events[0]
              ? t("hero.next", { title: events[0].title, date: formatDate(events[0].starts_at) })
              : undefined
          }
          zeroNote={t("hero.none")}
          href={events[0] ? eventHref(base, events[0].id, reader) : "#views"}
          linkLabel={events[0] ? t("hero.link") : t("hero.linkViews")}
        />
      ) : null}

      <div id="views" className="scroll-mt-24">
        <LinkTabs
          label={t("views.label")}
          tabs={views.map((v) => ({
            href: v === "upcoming" ? base : `${base}?view=${v}`,
            label: t(`views.${v}`),
            active: v === view,
          }))}
        />
      </div>

      {events.length === 0 ? (
        <EmptyState
          icon={PartyPopper}
          title={reader ? t("sharedWithYou.emptyTitle") : t(`empty.${view}Title`)}
          body={
            reader
              ? t("sharedWithYou.empty")
              : copy === "manager"
                ? t(`empty.${view}Manager`)
                : copy === "all"
                  ? t(`empty.${view}All`)
                  : t(`empty.${view}`)
          }
          action={
            !reader && manager && current ? (
              <Button asChild>
                <Link href={`${base}/new`}>
                  <Plus aria-hidden />
                  {t("new")}
                </Link>
              </Button>
            ) : null
          }
        />
      ) : (
        <div id="event-list" className="flex scroll-mt-24 flex-col gap-4">
          {groups.map((g) => (
            <section key={g.date} aria-labelledby={`d-${g.date}`} className="flex flex-col gap-2">
              <h2 id={`d-${g.date}`} className="text-muted-foreground text-sm font-semibold">
                {g.date}
              </h2>
              <Card>
                <CardContent className="p-0">
                  <ul className="divide-border divide-y">
                    {g.events.map((e) => (
                      <li key={e.id}>
                        <Link
                          href={eventHref(base, e.id, reader)}
                          className="hover:bg-surface-muted flex items-center gap-3 px-4 py-3 sm:px-6"
                        >
                          <span className="w-12 shrink-0 font-semibold tabular-nums">
                            {formatClock(e.starts_at)}
                          </span>
                          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="font-semibold">{e.title}</span>
                            <span className="text-muted-foreground text-sm">
                              {[
                                t(`types.${e.event_type}`),
                                e.space_id ? roomName.get(e.space_id) : null,
                                t("guestsCount", { count: guestsToCater(e) }),
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          </span>
                          <span className="flex shrink-0 flex-col items-end gap-1">
                            {allStatuses || e.status !== "confirmed" ? (
                              <Badge tone={STATUS_TONE[e.status]}>
                                {t(`statuses.${e.status}`)}
                              </Badge>
                            ) : null}
                            {e.status === "confirmed" && e.sheet_version === 0 && manager ? (
                              <span className="text-warning text-xs">{t("sheetNotIssued")}</span>
                            ) : e.sheet_changed_at && manager && e.sheet_version > 0 ? (
                              <span className="text-warning text-xs">{t("sheetChanged")}</span>
                            ) : null}
                          </span>
                          <ChevronRight aria-hidden className="text-muted-foreground size-4" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
