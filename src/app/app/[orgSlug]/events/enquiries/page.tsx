import type { Metadata } from "next";
import { OtherPropertyLine } from "@/components/other-property-line";
import { getTranslations } from "next-intl/server";
import { WordFilter } from "../../_hubs/word-filter";
import { PageHeader } from "@/components/app-shell/page-header";
import { EventsTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { departmentCover } from "@/core/department-kind";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { londonToday, nowMs } from "@/core/time";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { eventsWorkspace } from "@/modules/events/access";
import { addDays, londonDayStart } from "@/modules/events/calendar";
import { EnquiryList } from "@/modules/events/components/enquiry-list";
import { EventsLimitPage } from "@/modules/events/components/events-limit";
import { loadSpaces } from "@/modules/events/data";
import {
  ENQUIRY_COLUMNS,
  ROOM_TAKERS,
  roomsForDay,
  type Enquiry,
  type EnquiryStatus,
  type RoomBooking,
} from "@/modules/events/enquiries";

const VIEWS = { new: ["new"], answered: ["booked", "declined"], spam: ["spam"] } satisfies Record<
  string,
  EnquiryStatus[]
>;
type View = keyof typeof VIEWS;
/** Answered ones are for looking back: the newest are enough. */
const LATEST = 200;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("events.enquiries");
  return { title: t("title") };
}

/** What people asked for on the business's website, and the rooms that are free on each date. */
export default async function EnquiriesPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/events/enquiries">) {
  const { orgSlug } = await params;
  const query = await searchParams;
  const asked = String(query.view);
  const view: View = Object.hasOwn(VIEWS, asked) ? (asked as View) : "new";
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "events");
  // People who work with invoices read enquiries too; only the events team answers them.
  if (!can(ws, "events.invoices")) requirePermission(ws, "events.manage");
  const manages = can(ws, "events.manage");
  const [t, te] = await Promise.all([
    getTranslations("events.enquiries"),
    getTranslations("events"),
  ]);
  const slug = ws.organisation.slug;
  const org = ws.organisation.id;
  const base = `/app/${slug}/events`;
  const [{ current: working, properties }, cover] = await Promise.all([
    getCurrentProperty(ws),
    departmentCover(ws),
  ]);
  // A reminder names its property, because it can be another one than the one that is open.
  const current = properties.find((p) => p.id === query.at) ?? working;
  const elsewhere = current && working && current.id !== working.id;
  const viewHref = (v: View) => {
    const q = new URLSearchParams();
    if (v !== "new") q.set("view", v);
    if (elsewhere) q.set("at", current.id);
    return `${base}/enquiries${q.size ? `?${q}` : ""}`;
  };
  if (eventsWorkspace(ws, cover, current?.id ?? null).limited)
    return <EventsLimitPage title={t("title")} back={base} failed={cover.failed} />;
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} />
        <EventsTabs ws={ws} />
        <Alert tone="info">{te("chooseProperty")}</Alert>
      </div>
    );
  }

  const supabase = await createClient();
  const rows = (from: number, to: number) =>
    supabase
      .from("ev_enquiries")
      .select(ENQUIRY_COLUMNS)
      .eq("organisation_id", org)
      .eq("location_id", current.id)
      .in("status", VIEWS[view])
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to) as unknown as PromiseLike<{ data: Enquiry[] | null; error: null }>;
  const [{ data, error }, settings, { spaces, failed }] = await Promise.all([
    view === "new" ? fetchAll<Enquiry>(rows) : rows(0, LATEST - 1),
    supabase
      .from("ev_online_settings")
      .select("enabled, slug")
      .eq("organisation_id", org)
      .eq("location_id", current.id)
      .maybeSingle(),
    loadSpaces(supabase, org, current.id),
  ]);
  const enquiries = data ?? [];
  const today = londonToday();
  const days = enquiries.map((e) => e.wanted_on).filter((d) => d >= today);
  days.sort();
  const taken =
    view === "new" && days.length
      ? await fetchAll<RoomBooking>(
          (from, to) =>
            supabase
              .from("ev_events")
              .select("space_id, status, starts_at, ends_at, hold_until")
              .eq("organisation_id", org)
              .eq("location_id", current.id)
              .in("status", ROOM_TAKERS)
              .not("space_id", "is", null)
              .lt("starts_at", londonDayStart(addDays(days[days.length - 1], 1)))
              .gt("ends_at", londonDayStart(days[0]))
              .order("starts_at")
              .order("id")
              .range(from, to) as unknown as PromiseLike<{
              data: RoomBooking[] | null;
              error: null;
            }>,
        )
      : { data: [] as RoomBooking[], error: null };
  // Never "free" because the bookings could not be read: the rooms are left out instead.
  const roomsKnown = !failed && !taken.error;
  const rooms = new Map(
    view === "new" && roomsKnown
      ? enquiries.map((e) => [e.id, roomsForDay(spaces, taken.data ?? [], e.wanted_on, e.guests)])
      : [],
  );
  const on = settings.data?.enabled ?? false;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description", { property: current.name })}
        actions={
          elsewhere || !manages ? undefined : (
            <Button asChild>
              <Link href={`${base}/new`}>{te("new")}</Link>
            </Button>
          )
        }
      />
      <EventsTabs ws={ws} />
      {!error && !elsewhere && view === "new" && enquiries.length === 0 ? (
        <OtherPropertyLine ws={ws} what="enquiries" />
      ) : null}
      {query.gone ? <Alert tone="info">{t("alreadyAnswered")}</Alert> : null}
      {elsewhere ? (
        <Alert tone="info" live={false}>
          {t("otherProperty", { property: working.name })}
        </Alert>
      ) : null}
      {error || settings.error || (view === "new" && !roomsKnown) ? (
        <Alert tone="danger">{te("loadError")}</Alert>
      ) : null}
      {manages && !settings.error && !on && !elsewhere ? (
        <Alert tone="info" live={false}>
          {t("off")}{" "}
          <Link href={`${base}/settings/online`} className="font-semibold underline">
            {t("setUp")}
          </Link>
        </Alert>
      ) : null}
      <WordFilter
        label={t("views.label")}
        options={(Object.keys(VIEWS) as View[]).map((v) => ({
          href: viewHref(v),
          label: t(`views.${v}`),
          active: v === view,
        }))}
      />
      {error ? null : enquiries.length === 0 ? (
        <EmptyState title={t(`empty.${view}`)} body={t(`empty.${view}Body`)} />
      ) : (
        <>
          <EnquiryList
            orgSlug={slug}
            enquiries={enquiries}
            rooms={view === "new" ? rooms : null}
            manages={manages}
            now={nowMs()}
            today={today}
          />
          <p className="text-muted-foreground text-sm">
            {view === "new" && manages ? t("tellThem") : null}
            {view !== "new" && enquiries.length === LATEST ? t("latest", { count: LATEST }) : null}
          </p>
        </>
      )}
    </div>
  );
}
