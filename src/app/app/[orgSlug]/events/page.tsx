import type { Metadata } from "next";
import { OtherPropertyLine } from "@/components/other-property-line";
import { getTranslations } from "next-intl/server";
import { ListRows } from "../_hubs/list-rows";
import { WordFilter } from "../_hubs/word-filter";
import { PageHeader } from "@/components/app-shell/page-header";
import { EventsTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { getCurrentProperty } from "@/core/properties";
import { departmentCover } from "@/core/department-kind";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatClock, formatDate, nowMs } from "@/core/time";
import { eventsWorkspace } from "@/modules/events/access";
import { EventsLimit } from "@/modules/events/components/events-limit";
import { eventHref, isReader, listAccess, type EventListView } from "@/modules/events/reader-view";
import { guestsToCater } from "@/modules/events/constants";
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
    invoices: can(ws, "events.invoices"),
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

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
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
              <Link href={`${base}/new`}>{t("new")}</Link>
            </Button>
          ) : undefined
        }
      />
      {reader ? null : <EventsTabs ws={ws} />}
      {!error && view === "upcoming" && events.length === 0 ? (
        <OtherPropertyLine ws={ws} what="events" />
      ) : null}
      {limited ? <EventsLimit failed={cover.failed} /> : null}
      {error ? <Alert tone="danger">{t("loadError")}</Alert> : null}

      <WordFilter
        label={t("views.label")}
        options={views.map((v) => ({
          href: v === "upcoming" ? base : `${base}?view=${v}`,
          label: t(`views.${v}`),
          active: v === view,
        }))}
      />

      {error && events.length === 0 ? null : (
        <ListRows tone="peach" title={t(`views.${view}`)} count={events.length}>
          {events.length === 0 ? (
            <EmptyState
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
            />
          ) : null}
          {events.map((e) => {
            const sheet =
              e.status === "confirmed" && e.sheet_version === 0 && manager
                ? t("sheetNotIssued")
                : e.sheet_changed_at && manager && e.sheet_version > 0
                  ? t("sheetChanged")
                  : null;
            return (
              <li key={e.id}>
                <Link
                  href={eventHref(base, e.id, reader)}
                  className="hover:bg-surface-muted flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2 focus-visible:outline-offset-[-3px]"
                >
                  <span className="flex shrink-0 gap-x-2 tabular-nums sm:w-24 sm:flex-col">
                    <span>{formatDate(e.starts_at)}</span>
                    <span className="text-muted-foreground sm:text-sm">
                      {formatClock(e.starts_at)}
                    </span>
                  </span>
                  <span className="order-last flex w-full min-w-0 flex-col sm:order-none sm:w-auto sm:flex-1">
                    <span className="leading-[1.45] font-semibold break-words">{e.title}</span>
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
                  <span className="ml-auto flex shrink-0 flex-col items-end">
                    {allStatuses || e.status !== "confirmed" ? (
                      <span className="font-bold">{t(`statuses.${e.status}`)}</span>
                    ) : null}
                    {sheet ? (
                      <span className="text-sm font-bold text-(--danger-text)">{sheet}</span>
                    ) : null}
                  </span>
                </Link>
              </li>
            );
          })}
        </ListRows>
      )}
    </div>
  );
}
