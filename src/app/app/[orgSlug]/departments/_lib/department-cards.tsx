import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import {
  Ban,
  BedDouble,
  BookOpen,
  CalendarClock,
  CalendarDays,
  CircleAlert,
  Clock4,
  Hammer,
  Hourglass,
  LogIn,
  Luggage,
  Megaphone,
  MessagesSquare,
  Package,
  PartyPopper,
  Receipt,
  Settings2,
  ShieldCheck,
  SquareCheckBig,
  TriangleAlert,
  Users,
  UtensilsCrossed,
  Wrench,
  ClipboardList,
  type LucideIcon,
} from "lucide-react";
import Link from "@/components/ui/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { TileLink } from "@/components/workspace/tile-link";
import { canApprove } from "@/components/approvals/approvals";
import { formatPence } from "@/core/money";
import { isNextControlFlow } from "@/core/server-action";
import { can, type Workspace } from "@/core/tenancy";
import { formatClock, formatDate, formatDateTime, formatTime, nowMs } from "@/core/time";
import { STATUS_TONE, guestsToCater, type EventStatus } from "@/modules/events/constants";
import { eventHref, isReader, type EventsAccess } from "@/modules/events/reader-view";
import { ROOM_STATES } from "@/modules/housekeeping/constants";
import type { LostCategory } from "@/modules/housekeeping/lost";
import { loadDeptRotaDay, rotaRows } from "@/modules/rota/dept-day";
import { ToneBadge } from "@/modules/spa/components/booking-tone";
import { arrivals, loadSpaDay, therapistTime } from "@/modules/spa/dept-day";
import { bookingTone, clashes } from "@/modules/spa/diary";
import { loadAllergenCounts, type Loaded } from "../../_dashboard/data";
import { ownItemsOnly, type DepartmentCardKey } from "./cards";
import {
  loadBriefings,
  loadCovers,
  loadEvents,
  loadFoodSafetyDue,
  loadHandovers,
  loadHotelToday,
  loadIssues,
  loadLostHeld,
  loadLowStock,
  loadOffNow,
  loadPrep,
  loadRefusalsToday,
  loadRoomFaults,
  loadRooms,
  loadServicesDue,
  loadSpaCharges,
  loadSpaWaiting,
  loadTasks,
  loadUrgentJobs,
  type EventRow,
  type JobRow,
  type Place,
} from "./data";
import { RetryButton } from "./retry-button";

/**
 * The cards of a department's home. Each one reads only through a loader in `data.ts` (or the
 * spa and rota day loaders the first panel uses), so cards share reads, and each says "Could
 * not load" with "Try again" when its read failed: never an empty list, 0 or "all done".
 * Records with no department are labelled "Whole property", allergens "Whole business".
 */
export type DepartmentRow = {
  id: string;
  name: string;
  kind: string;
  location_id: string | null;
};

export type CardProps = {
  ws: Workspace;
  dept: DepartmentRow;
  manages: boolean;
  place: Place;
  /** The property whose spa this department runs, if it runs one. */
  spaLocationId: string | null;
  /** Today in London, YYYY-MM-DD. */
  day: string;
};

const ROWS = 4;
/** People on the spa's free time card. */
const PEOPLE = 8;

const linkClass =
  "text-accent-text inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-semibold hover:underline";

const base = (ws: Workspace) => `/app/${ws.organisation.slug}`;
const words = () => getTranslations("departmentHome");

type Row = {
  id: string;
  href?: string;
  title: ReactNode;
  meta?: ReactNode;
  side?: ReactNode;
};

/** The one frame every card uses: icon, title, whose records these are, a link, the content. */
async function Frame({
  icon: Icon,
  title,
  scope,
  href,
  linkLabel,
  count,
  children,
}: {
  icon: LucideIcon;
  title: string;
  scope?: string | null;
  href?: string;
  linkLabel?: string;
  count?: number;
  children: ReactNode;
}) {
  const t = await words();
  return (
    <Card className="h-full">
      <CardHeader
        className="pb-2"
        action={
          href ? (
            <Link href={href} className={linkClass}>
              {linkLabel ?? t("seeAll")}
              <span className="sr-only">{t("seeAllOf", { title })}</span>
            </Link>
          ) : undefined
        }
      >
        <CardTitle className="flex items-center gap-2">
          <Icon className="text-accent-text size-5 shrink-0" aria-hidden />
          {title}
          {count ? <Badge tone="neutral">{count}</Badge> : null}
        </CardTitle>
        {scope ? <p className="text-muted-foreground text-xs font-semibold">{scope}</p> : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-2">{children}</CardContent>
    </Card>
  );
}

/** What a card shows instead of its content when it could not be read. */
export async function CardFailed({ title }: { title: string }) {
  const t = await words();
  return (
    <Card className="h-full">
      <CardHeader className="pb-2">
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-3">
        <Alert tone="warning" live={false} className="w-full">
          {t("loadFailed")}
        </Alert>
        <RetryButton
          label={t("tryAgain")}
          busyLabel={t("tryingAgain")}
          name={t("tryAgainFor", { title })}
        />
      </CardContent>
    </Card>
  );
}

const Quiet = ({ children }: { children: ReactNode }) => (
  <p className="text-muted-foreground text-sm">{children}</p>
);

function Rows({ rows }: { rows: Row[] }) {
  return (
    <ul className="flex flex-col gap-1">
      {rows.map((r) => {
        const body = (
          <>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium break-words">{r.title}</span>
              {r.meta ? (
                <span className="text-muted-foreground block text-xs">{r.meta}</span>
              ) : null}
            </span>
            {r.side}
          </>
        );
        const row = "-mx-2 flex min-h-11 items-center gap-2 rounded-md px-2 py-1.5";
        return (
          <li key={r.id}>
            {r.href ? (
              <Link href={r.href} className={`${row} hover:bg-surface-muted`}>
                {body}
              </Link>
            ) : (
              <div className={row}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** A figure with its words, for cards that count rather than list. */
function Figures({ items }: { items: { label: string; value: ReactNode; tone?: "danger" }[] }) {
  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-2">
      {items.map((i) => (
        <div key={i.label} className="flex flex-col-reverse">
          <dt className="text-muted-foreground text-xs">{i.label}</dt>
          <dd
            className={`text-xl font-bold tabular-nums ${i.tone === "danger" ? "text-danger" : ""}`}
          >
            {i.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Draws a loaded card: nothing when the person may not have it, "Could not load" with "Try
 * again" when the read failed, else the content.
 */
async function draw<T>(
  title: string,
  loaded: Loaded<T>,
  content: (data: T) => ReactNode | Promise<ReactNode>,
) {
  if (loaded.error === "hidden") return null;
  if (loaded.error) return <CardFailed title={title} />;
  return content(loaded.data);
}

async function wholeProperty(place: Place) {
  const t = await words();
  return t(place.several ? "scope.properties" : "scope.property");
}

// The department's own records --------------------------------------------------------------------

async function ManageCard({ ws, dept, manages }: CardProps) {
  if (!manages) return null;
  const t = await getTranslations("departmentPage");
  const b = base(ws);
  const m = ws.enabledModules;
  const links = [
    m.has("rota") && can(ws, "rota.manage")
      ? { href: `${b}/rota?dept=${dept.id}`, label: t("manage.rota") }
      : null,
    canApprove(ws) ? { href: `${b}/approvals`, label: t("manage.approvals") } : null,
    m.has("tasks") && can(ws, "tasks.manage")
      ? { href: `${b}/tasks`, label: t("manage.tasks") }
      : null,
    m.has("briefings") && can(ws, "briefings.publish")
      ? { href: `${b}/briefings/new`, label: t("manage.briefing") }
      : null,
    m.has("staff") && can(ws, "staff.view")
      ? { href: `${b}/staff`, label: t("manage.team") }
      : null,
    can(ws, "locations.manage")
      ? { href: `${b}/settings/locations`, label: t("manage.settings") }
      : null,
  ].filter((l): l is { href: string; label: string } => l !== null);
  return (
    <Frame icon={Settings2} title={t("manage.title")}>
      {links.length === 0 ? (
        <Quiet>{t("manage.none")}</Quiet>
      ) : (
        <ul className="flex flex-wrap gap-x-6 gap-y-1">
          {links.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className={linkClass}>
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Frame>
  );
}

async function OnShiftCard({ ws, dept, day }: CardProps) {
  const t = await words();
  const title = t("cards.on_shift");
  return draw(title, await loadDeptRotaDay(ws, dept.id, dept.location_id, day), (data) => {
    const rows = rotaRows(data, nowMs()).filter((r) => r.state !== "finished");
    return (
      <Frame
        icon={Users}
        title={title}
        href={`${base(ws)}/rota?dept=${dept.id}`}
        linkLabel={t("onShift.open")}
        count={rows.length}
      >
        {rows.length === 0 ? (
          <Quiet>{data.shifts.length ? t("onShift.finished") : t("onShift.empty")}</Quiet>
        ) : (
          <Rows
            rows={rows.slice(0, 6).map((r) => ({
              id: r.id,
              title: r.membershipId ? (r.name ?? t("nameUnknown")) : t("onShift.openShift"),
              meta: [
                t("span", { from: formatClock(r.startsAt), to: formatClock(r.endsAt) }),
                r.roleLabel,
              ]
                .filter(Boolean)
                .join(" · "),
              side: r.draft ? (
                <Badge tone="draft">{t("onShift.unpublished")}</Badge>
              ) : r.state === "now" ? (
                <Badge tone="success">{t("onShift.now")}</Badge>
              ) : null,
            }))}
          />
        )}
        {rows.length > 6 ? <Quiet>{t("more", { count: rows.length - 6 })}</Quiet> : null}
        {data.levels?.length === 0 ? <Quiet>{t("onShift.noLevels")}</Quiet> : null}
      </Frame>
    );
  });
}

async function TasksCard({ ws, dept }: CardProps) {
  const t = await words();
  const own = ownItemsOnly("tasks", ws);
  const title = t(own ? "cards.tasksOwn" : "cards.tasks");
  return draw(title, await loadTasks(ws, dept.id), ({ rows, count }) => (
    <Frame icon={SquareCheckBig} title={title} href={`${base(ws)}/tasks`} count={count}>
      {count === 0 ? (
        <Quiet>{t(own ? "tasks.emptyOwn" : "tasks.empty")}</Quiet>
      ) : (
        <Rows
          rows={rows.map((r) => ({
            id: r.id,
            href: `${base(ws)}/tasks/${r.id}`,
            title: r.title,
            meta: r.due_at ? t("due", { time: formatDateTime(r.due_at) }) : null,
            side:
              r.due_at && Date.parse(r.due_at) < nowMs() ? (
                <Badge tone="overdue">{t("overdue")}</Badge>
              ) : null,
          }))}
        />
      )}
    </Frame>
  ));
}

async function BriefingsCard({ ws, dept, day }: CardProps) {
  const t = await words();
  const title = t("cards.briefings");
  return draw(title, await loadBriefings(ws, dept.id, day), (rows) => (
    <Frame icon={Megaphone} title={title} href={`${base(ws)}/briefings`} count={rows.length}>
      {rows.length === 0 ? (
        <Quiet>{t("briefings.empty")}</Quiet>
      ) : (
        <Rows
          rows={rows.map((r) => ({
            id: r.id,
            href: `${base(ws)}/briefings/${r.id}`,
            title: r.title,
          }))}
        />
      )}
    </Frame>
  ));
}

async function IssuesCard({ ws, dept }: CardProps) {
  const t = await words();
  const own = ownItemsOnly("issues", ws);
  const title = t(own ? "cards.issuesOwn" : "cards.issues");
  return draw(title, await loadIssues(ws, dept.id), ({ rows, count }) => (
    <Frame icon={TriangleAlert} title={title} href={`${base(ws)}/issues`} count={count}>
      {count === 0 ? (
        <Quiet>{t(own ? "issues.emptyOwn" : "issues.empty")}</Quiet>
      ) : (
        <Rows
          rows={rows.map((r) => ({
            id: r.id,
            href: `${base(ws)}/issues/${r.id}`,
            title: r.title,
            meta: formatDateTime(r.reported_at),
          }))}
        />
      )}
    </Frame>
  ));
}

async function HandoversCard({ ws, dept, place }: CardProps) {
  const t = await words();
  const title = t("cards.handovers");
  return draw(title, await loadHandovers(ws, dept.id, place), async (rows) => {
    const scope = await wholeProperty(place);
    return (
      <Frame icon={MessagesSquare} title={title} href={`${base(ws)}/handovers`}>
        {rows.length === 0 ? (
          <Quiet>{t("handovers.empty")}</Quiet>
        ) : (
          <Rows
            rows={rows.map((r) => ({
              id: r.id,
              href: `${base(ws)}/handovers/${r.id}`,
              title: r.shift_label,
              meta: [formatDateTime(r.submitted_at), r.department_id ? null : scope]
                .filter(Boolean)
                .join(" · "),
              side: r.acknowledged_at ? null : (
                <Badge tone="warning">{t("handovers.unread")}</Badge>
              ),
            }))}
          />
        )}
      </Frame>
    );
  });
}

// Service ----------------------------------------------------------------------------------------

async function CoversCard({ ws, place, day }: CardProps) {
  const t = await words();
  const title = t("cards.covers");
  return draw(title, await loadCovers(ws, place, day), async (c) => (
    <Frame icon={Users} title={title} scope={await wholeProperty(place)}>
      {c.today === null ? (
        <Quiet>{t("covers.none")}</Quiet>
      ) : (
        <Figures items={[{ label: t("covers.today"), value: c.today }]} />
      )}
      <Quiet>
        {c.tomorrow === null
          ? t("covers.tomorrowNone")
          : t("covers.tomorrow", { count: c.tomorrow })}
      </Quiet>
    </Frame>
  ));
}

function eventRows(
  ws: Workspace,
  list: EventRow[],
  t: Awaited<ReturnType<typeof words>>,
  te: Awaited<ReturnType<typeof getTranslations<"events">>>,
  withDate: boolean,
  access: EventsAccess,
): Row[] {
  const reader = isReader(access);
  const sheet = (e: EventRow) =>
    !e.sheet_issued_at
      ? t("events.sheetNone")
      : e.sheet_changed_at && e.sheet_changed_at > e.sheet_issued_at
        ? t("events.sheetChanged")
        : t("events.sheetIssued");
  return list.slice(0, ROWS).map((e) => ({
    id: e.id,
    href: eventHref(`${base(ws)}/events`, e.id, reader),
    title: e.title,
    meta: [
      withDate
        ? `${formatDate(e.starts_at)} ${formatClock(e.starts_at)}`
        : t("span", { from: formatClock(e.starts_at), to: formatClock(e.ends_at) }),
      t("events.guests", { count: guestsToCater(e) }),
      sheet(e),
    ].join(" · "),
    side:
      e.status === "confirmed" ? null : (
        <Badge tone={STATUS_TONE[e.status as EventStatus]}>
          {te(`statuses.${e.status as EventStatus}`)}
        </Badge>
      ),
  }));
}

function eventsCard(which: "today" | "upcoming") {
  return async function EventsCard({ ws, place, day }: CardProps) {
    const [t, te] = await Promise.all([words(), getTranslations("events")]);
    const title = t(which === "today" ? "cards.events" : "cards.events_upcoming");
    return draw(title, await loadEvents(ws, place, day), async (events) => {
      const list = events[which];
      return (
        <Frame
          icon={which === "today" ? PartyPopper : CalendarDays}
          title={title}
          scope={await wholeProperty(place)}
          href={`${base(ws)}/events`}
          count={list.length}
        >
          {list.length === 0 ? (
            <Quiet>{t(which === "today" ? "events.noneToday" : "events.noneUpcoming")}</Quiet>
          ) : (
            <Rows rows={eventRows(ws, list, t, te, which === "upcoming", events.access)} />
          )}
        </Frame>
      );
    });
  };
}

async function EightySixCard({ ws, place }: CardProps) {
  const [t, tf] = await Promise.all([words(), getTranslations("fnb.eightySix")]);
  const title = t("cards.eighty_six");
  return draw(title, await loadOffNow(ws, place), async (rows) => (
    <Frame
      icon={Ban}
      title={title}
      scope={await wholeProperty(place)}
      href={`${base(ws)}/eighty-six`}
      count={rows.length}
    >
      {rows.length === 0 ? (
        <Quiet>{tf("noneActive")}</Quiet>
      ) : (
        <Rows
          rows={rows.slice(0, ROWS).map((r) => ({
            id: r.id,
            title: r.name,
            meta: [tf(`areas.${r.area}`), tf("since", { time: formatClock(r.marked_at) })].join(
              " · ",
            ),
          }))}
        />
      )}
      {rows.length > ROWS ? <Quiet>{t("more", { count: rows.length - ROWS })}</Quiet> : null}
    </Frame>
  ));
}

async function AllergensCard({ ws }: CardProps) {
  const t = await words();
  const title = t("cards.allergens");
  return draw(title, await loadAllergenCounts(ws), ({ approved, total }) => (
    <Frame
      icon={UtensilsCrossed}
      title={title}
      scope={t("scope.business")}
      href={`${base(ws)}/allergens`}
    >
      {total === 0 ? (
        <Quiet>{t("allergens.none")}</Quiet>
      ) : (
        <>
          <p className="text-sm">{t("allergens.approved", { approved, total })}</p>
          {approved < total ? (
            <p className="text-warning text-sm font-semibold">
              {t("allergens.missing", { count: total - approved })}
            </p>
          ) : null}
          <Quiet>{t("allergens.note")}</Quiet>
        </>
      )}
    </Frame>
  ));
}

async function PrepCard({ ws, dept, place, day }: CardProps) {
  const t = await words();
  const title = t("cards.prep");
  return draw(title, await loadPrep(ws, dept.id, place, day), async (prep) => (
    <Frame
      icon={ClipboardList}
      title={title}
      scope={prep?.shared ? await wholeProperty(place) : null}
      href={`${base(ws)}/kitchen/prep`}
    >
      {prep === null ? (
        <Quiet>{t("prep.none")}</Quiet>
      ) : prep.total === 0 ? (
        <Quiet>{t("prep.noTasks")}</Quiet>
      ) : (
        <>
          <Figures
            items={[
              { label: t("prep.open"), value: prep.open },
              { label: t("prep.done"), value: prep.done },
            ]}
          />
          {prep.next.length ? (
            <Rows rows={prep.next.map((n) => ({ id: n.id, title: n.name }))} />
          ) : null}
        </>
      )}
    </Frame>
  ));
}

async function FoodSafetyCard({ ws, dept, place, day }: CardProps) {
  const t = await words();
  const title = t("cards.food_safety");
  const loaded = await loadFoodSafetyDue(ws, dept.id, dept.kind === "kitchen", place, day);
  // Someone who may not record checks keeps the plain link the page always had.
  if (loaded.error === "hidden") {
    return (
      <TileLink
        href={`${base(ws)}/food-safety`}
        icon={ShieldCheck}
        title={title}
        detail={t("links.food_safety")}
      />
    );
  }
  return draw(title, loaded, async ({ temperatures, cleaning, elsewhere, unchecked }) => (
    <Frame
      icon={ShieldCheck}
      title={title}
      scope={cleaning ? await wholeProperty(place) : null}
      href={`${base(ws)}/food-safety`}
    >
      <p className="text-sm">
        {temperatures.total === 0
          ? t("foodSafety.noEquipment")
          : t("foodSafety.temperatures", { done: temperatures.done, total: temperatures.total })}
      </p>
      {temperatures.problem ? (
        <p className="text-danger text-sm font-semibold">
          {t("foodSafety.outOfRange", { count: temperatures.problem })}
        </p>
      ) : null}
      {unchecked.length ? (
        <Quiet>
          {t("foodSafety.unchecked", { names: unchecked.slice(0, 3).join(", ") })}
          {unchecked.length > 3 ? ` ${t("andMore", { count: unchecked.length - 3 })}` : null}
        </Quiet>
      ) : null}
      {elsewhere ? <Quiet>{t("foodSafety.elsewhere", { count: elsewhere })}</Quiet> : null}
      {cleaning ? (
        <p className="text-sm">
          {cleaning.total === 0
            ? t("foodSafety.noCleaning")
            : t("foodSafety.cleaning", { done: cleaning.done, total: cleaning.total })}
        </p>
      ) : null}
    </Frame>
  ));
}

async function StockCard({ ws, place }: CardProps) {
  const t = await words();
  const title = t("cards.stock");
  return draw(title, await loadLowStock(ws, place), async ({ low, total, noLevel }) => (
    <Frame
      icon={Package}
      title={title}
      scope={await wholeProperty(place)}
      href={`${base(ws)}/stock`}
      count={low.length}
    >
      {total === 0 ? (
        <Quiet>{t("stock.noItems")}</Quiet>
      ) : low.length === 0 ? (
        <Quiet>{t("stock.none")}</Quiet>
      ) : (
        <Rows
          rows={low.slice(0, ROWS).map((i) => ({
            id: i.id,
            title: i.name,
            meta:
              i.reorder_level === null
                ? t("stock.left", { quantity: i.on_hand })
                : t("stock.leftOf", { quantity: i.on_hand, level: i.reorder_level }),
            side: (
              <Badge tone={i.on_hand <= 0 ? "danger" : "warning"}>
                {t(i.on_hand <= 0 ? "stock.out" : "stock.low")}
              </Badge>
            ),
          }))}
        />
      )}
      {low.length > ROWS ? <Quiet>{t("more", { count: low.length - ROWS })}</Quiet> : null}
      {noLevel ? <Quiet>{t("stock.noLevel", { count: noLevel })}</Quiet> : null}
    </Frame>
  ));
}

async function RefusalsCard({ ws, place, day }: CardProps) {
  const t = await words();
  const all = can(ws, "fnb.refusals_view");
  const title = t(all ? "cards.refusals" : "cards.refusalsOwn");
  return draw(title, await loadRefusalsToday(ws, place, day), async ({ count, toReview }) => (
    <Frame
      icon={Ban}
      title={title}
      scope={await wholeProperty(place)}
      href={`${base(ws)}/bar/refusals`}
    >
      {count === 0 ? (
        <Quiet>{t(all ? "refusals.none" : "refusals.noneOwn")}</Quiet>
      ) : (
        <Figures
          items={[
            { label: t("refusals.today"), value: count },
            ...(all ? [{ label: t("refusals.toReview"), value: toReview }] : []),
          ]}
        />
      )}
    </Frame>
  ));
}

// Rooms and the hotel ----------------------------------------------------------------------------

async function RoomsCard({ ws, dept, place }: CardProps) {
  const [t, th] = await Promise.all([words(), getTranslations("housekeeping")]);
  const title = t("cards.rooms");
  const loaded = await loadRooms(ws, dept.id, dept.kind === "housekeeping", place);
  return draw(title, loaded, async ({ total, counts, shared }) => (
    <Frame
      icon={BedDouble}
      title={title}
      scope={shared ? await wholeProperty(place) : null}
      href={`${base(ws)}/housekeeping`}
      linkLabel={t("rooms.open")}
    >
      {total === 0 ? (
        <Quiet>{t("rooms.none")}</Quiet>
      ) : (
        <Figures
          items={[...ROOM_STATES]
            .reverse()
            .map((s) => ({ label: th(`states.${s}`), value: counts[s] }))}
        />
      )}
    </Frame>
  ));
}

async function LostPropertyCard({ ws, place, day }: CardProps) {
  const [t, tl] = await Promise.all([words(), getTranslations("housekeeping.lost")]);
  const title = t("cards.lost_property");
  return draw(title, await loadLostHeld(ws, place), async ({ rows, count }) => (
    <Frame
      icon={Luggage}
      title={title}
      scope={await wholeProperty(place)}
      href={`${base(ws)}/housekeeping/lost`}
      count={count}
    >
      {count === 0 ? (
        <Quiet>{t("lost.none")}</Quiet>
      ) : (
        <Rows
          rows={rows.map((r) => ({
            id: r.id,
            href: `${base(ws)}/housekeeping/lost/${r.id}`,
            title: tl(`categories.${r.category as LostCategory}`),
            meta: [
              t("lost.found", { date: formatDate(r.found_at) }),
              t("lost.keepUntil", { date: formatDate(r.dispose_after) }),
            ].join(" · "),
            side: r.dispose_after < day ? <Badge tone="dueSoon">{t("lost.past")}</Badge> : null,
          }))}
        />
      )}
    </Frame>
  ));
}

async function ArrivalsCard({ ws, place, day }: CardProps) {
  const t = await words();
  const title = t("cards.arrivals");
  return draw(title, await loadHotelToday(ws, place, day), async ({ connected, today }) => {
    const sum = (key: "arrivals_rooms" | "departures_rooms" | "inhouse_rooms") => {
      const known = today.flatMap((r) => (r[key] === null ? [] : [Number(r[key])]));
      return known.length ? known.reduce((n, v) => n + v, 0) : t("hotel.unknown");
    };
    return (
      <Frame icon={LogIn} title={title} scope={await wholeProperty(place)}>
        {!connected ? (
          <Quiet>{t("hotel.notConnected")}</Quiet>
        ) : today.length === 0 ? (
          <Quiet>{t("hotel.noneToday")}</Quiet>
        ) : (
          <Figures
            items={[
              { label: t("hotel.arrivals"), value: sum("arrivals_rooms") },
              { label: t("hotel.departures"), value: sum("departures_rooms") },
              { label: t("hotel.inHouse"), value: sum("inhouse_rooms") },
            ]}
          />
        )}
      </Frame>
    );
  });
}

// Maintenance ------------------------------------------------------------------------------------

async function jobRows(ws: Workspace, rows: JobRow[], day: string): Promise<Row[]> {
  const [t, tm] = await Promise.all([words(), getTranslations("maintenance")]);
  return rows.map((j) => ({
    id: j.id,
    href: `${base(ws)}/maintenance/${j.id}`,
    title: j.title,
    meta: [
      tm(`statuses.${j.status as "reported"}`),
      j.due_on ? t("due", { time: formatDate(j.due_on) }) : null,
    ]
      .filter(Boolean)
      .join(" · "),
    side: (
      <span className="flex shrink-0 flex-col items-end gap-1">
        {j.priority === "urgent" ? <Badge tone="critical">{tm("priorities.urgent")}</Badge> : null}
        {j.due_on && j.due_on < day ? <Badge tone="overdue">{t("overdue")}</Badge> : null}
      </span>
    ),
  }));
}

async function JobsCard({ ws, place, day }: CardProps) {
  const t = await words();
  const title = t("cards.jobs");
  return draw(title, await loadUrgentJobs(ws, place, day), async (rows) => (
    <Frame
      icon={Wrench}
      title={title}
      scope={await wholeProperty(place)}
      href={`${base(ws)}/maintenance`}
      count={rows.length}
    >
      {rows.length === 0 ? (
        <Quiet>{t("jobs.none")}</Quiet>
      ) : (
        <Rows rows={await jobRows(ws, rows.slice(0, ROWS), day)} />
      )}
    </Frame>
  ));
}

async function FaultsCard({ ws, place, day }: CardProps) {
  const t = await words();
  const title = t("cards.faults");
  return draw(title, await loadRoomFaults(ws, place), async ({ rows, count }) => (
    <Frame
      icon={Hammer}
      title={title}
      scope={await wholeProperty(place)}
      href={`${base(ws)}/maintenance`}
      count={count}
    >
      {count === 0 ? (
        <Quiet>{t("faults.none")}</Quiet>
      ) : (
        <Rows rows={await jobRows(ws, rows, day)} />
      )}
    </Frame>
  ));
}

async function ServicesCard({ ws, place, day }: CardProps) {
  const t = await words();
  const title = t("cards.services");
  return draw(title, await loadServicesDue(ws, place, day), async ({ rows, count }) => (
    <Frame
      icon={CalendarClock}
      title={title}
      scope={await wholeProperty(place)}
      href={`${base(ws)}/maintenance/equipment`}
      count={count}
    >
      {count === 0 ? (
        <Quiet>{t("services.none")}</Quiet>
      ) : (
        <Rows
          rows={rows.map((r) => ({
            id: r.id,
            href: `${base(ws)}/maintenance/equipment/${r.id}`,
            title: r.name,
            meta: t("due", { time: formatDate(r.next_service_on) }),
            side:
              r.next_service_on && r.next_service_on < day ? (
                <Badge tone="overdue">{t("overdue")}</Badge>
              ) : null,
          }))}
        />
      )}
    </Frame>
  ));
}

// Spa --------------------------------------------------------------------------------------------

async function SpaArrivalsCard({ ws, spaLocationId, day }: CardProps) {
  if (!spaLocationId) return null;
  const t = await words();
  const tb = await getTranslations("spa.board");
  const title = t("cards.spa_arrivals");
  return draw(title, await loadSpaDay(ws, spaLocationId, day), (data) => {
    const { late, next } = arrivals(data.appointments, nowMs());
    const all = [...late, ...next];
    return (
      <Frame icon={LogIn} title={title} href={`${base(ws)}/spa/diary`} count={all.length}>
        {all.length === 0 ? (
          <Quiet>{t("spa.noArrivals")}</Quiet>
        ) : (
          <Rows
            rows={all.slice(0, ROWS).map(({ appointment: a, lateMinutes, bookingId }) => ({
              id: bookingId,
              href: `${base(ws)}/spa/appointments/${a.id}`,
              title: `${formatClock(a.starts_at)} · ${a.guest_name ?? t("spa.guestUnknown")}`,
              meta: [a.treatmentName, a.therapistName].filter(Boolean).join(" · "),
              side: (
                <span className="flex flex-wrap justify-end gap-1">
                  {lateMinutes ? (
                    <Badge tone="warning">{t("spa.late", { minutes: lateMinutes })}</Badge>
                  ) : null}
                  <ToneBadge tone={bookingTone(a)} label={tb(`tone.${bookingTone(a)}`)} />
                </span>
              ),
            }))}
          />
        )}
        {all.length > ROWS ? <Quiet>{t("more", { count: all.length - ROWS })}</Quiet> : null}
      </Frame>
    );
  });
}

async function SpaGapsCard({ ws, spaLocationId, day }: CardProps) {
  if (!spaLocationId) return null;
  const t = await words();
  const title = t("cards.spa_gaps");
  return draw(title, await loadSpaDay(ws, spaLocationId, day), (data) => {
    // Everyone, with a reason in words for whoever has no free time to show.
    const people = therapistTime(data, nowMs()).sort(
      (a, b) => Number(b.state === "free") - Number(a.state === "free"),
    );
    const meta = (p: (typeof people)[number]) =>
      p.state === "free"
        ? [
            p.gaps.length
              ? p.gaps
                  .map((g) => t("span", { from: formatClock(g.from), to: formatClock(g.to) }))
                  .join(", ")
              : t("spa.gaps.full"),
            p.untimedBreak ? t("spa.gaps.untimed", { minutes: p.untimedBreak }) : null,
          ]
            .filter(Boolean)
            .join(" · ")
        : t(`spa.gaps.${p.state}`);
    return (
      <Frame icon={Clock4} title={title} href={`${base(ws)}/spa/diary`}>
        {people.length === 0 ? (
          <Quiet>{t("spa.gaps.noTherapists")}</Quiet>
        ) : (
          <Rows
            rows={people.slice(0, PEOPLE).map((p) => ({
              id: p.id,
              title: p.name ?? t("nameUnknown"),
              meta: meta(p),
            }))}
          />
        )}
        {people.length > PEOPLE ? (
          <Quiet>{t("more", { count: people.length - PEOPLE })}</Quiet>
        ) : null}
      </Frame>
    );
  });
}

async function SpaClashesCard({ ws, spaLocationId, day }: CardProps) {
  if (!spaLocationId) return null;
  const t = await words();
  const title = t("cards.spa_clashes");
  return draw(title, await loadSpaDay(ws, spaLocationId, day), (data) => {
    const rows = clashes(data.appointments);
    return (
      <Frame icon={CircleAlert} title={title} href={`${base(ws)}/spa/diary`} count={rows.length}>
        {rows.length === 0 ? (
          <Quiet>{t("spa.noClashes")}</Quiet>
        ) : (
          <Rows
            rows={rows.slice(0, ROWS).map(({ appointment: a, problems }) => ({
              id: a.id,
              href: `${base(ws)}/spa/appointments/${a.id}`,
              title: `${formatClock(a.starts_at)} · ${a.guest_name ?? t("spa.guestUnknown")}`,
              meta: problems.map((p) => t(`spa.problems.${p}`)).join(" · "),
            }))}
          />
        )}
        {rows.length > ROWS ? <Quiet>{t("more", { count: rows.length - ROWS })}</Quiet> : null}
      </Frame>
    );
  });
}

async function SpaWaitlistCard({ ws, spaLocationId, day }: CardProps) {
  if (!spaLocationId) return null;
  const t = await words();
  const title = t("cards.spa_waitlist");
  return draw(title, await loadSpaWaiting(ws, spaLocationId, day), (rows) => (
    <Frame icon={Hourglass} title={title} href={`${base(ws)}/spa/waitlist`} count={rows.length}>
      {rows.length === 0 ? (
        <Quiet>{t("spa.noWaitlist")}</Quiet>
      ) : (
        <Rows
          rows={rows.slice(0, ROWS).map((r) => ({
            id: r.id,
            title: r.guest_name,
            meta: [
              r.on_date === day ? t("today") : formatDate(r.on_date),
              r.earliest && r.latest
                ? t("span", { from: formatTime(r.earliest), to: formatTime(r.latest) })
                : r.earliest
                  ? t("spa.after", { time: formatTime(r.earliest) })
                  : r.latest
                    ? t("spa.before", { time: formatTime(r.latest) })
                    : t("spa.anyTime"),
            ].join(" · "),
            side: r.status === "offered" ? <Badge tone="info">{t("spa.offered")}</Badge> : null,
          }))}
        />
      )}
    </Frame>
  ));
}

async function SpaChargesCard({ ws, spaLocationId }: CardProps) {
  if (!spaLocationId) return null;
  const t = await words();
  const title = t("cards.spa_charges");
  return draw(title, await loadSpaCharges(ws, spaLocationId), (rows) => (
    <Frame icon={Receipt} title={title} href={`${base(ws)}/spa`} count={rows.length}>
      {rows.length === 0 ? (
        <Quiet>{t("spa.noCharges")}</Quiet>
      ) : (
        <Rows
          rows={rows.slice(0, ROWS).map((r) => ({
            id: r.booking_id,
            href: `${base(ws)}/spa/bookings/${r.ref}`,
            title: r.guest_stay_ref
              ? t("spa.chargeRoom", { room: r.guest_stay_ref })
              : t("spa.chargeNoRoom"),
            meta: r.ref,
            side: <span className="text-sm font-semibold">{formatPence(r.total_pence)}</span>,
          }))}
        />
      )}
    </Frame>
  ));
}

async function ProceduresCard({ ws }: CardProps) {
  const t = await words();
  return (
    <TileLink
      href={`${base(ws)}/sops`}
      icon={BookOpen}
      title={t("cards.procedures")}
      detail={t("links.procedures")}
    />
  );
}

const CARDS: Record<DepartmentCardKey, (p: CardProps) => Promise<ReactNode>> = {
  manage: ManageCard,
  on_shift: OnShiftCard,
  tasks: TasksCard,
  briefings: BriefingsCard,
  issues: IssuesCard,
  rooms: RoomsCard,
  food_safety: FoodSafetyCard,
  allergens: AllergensCard,
  stock: StockCard,
  events: eventsCard("today"),
  procedures: ProceduresCard,
  covers: CoversCard,
  eighty_six: EightySixCard,
  refusals: RefusalsCard,
  prep: PrepCard,
  faults: FaultsCard,
  lost_property: LostPropertyCard,
  arrivals: ArrivalsCard,
  handovers: HandoversCard,
  jobs: JobsCard,
  services: ServicesCard,
  events_upcoming: eventsCard("upcoming"),
  spa_arrivals: SpaArrivalsCard,
  spa_gaps: SpaGapsCard,
  spa_waitlist: SpaWaitlistCard,
  spa_clashes: SpaClashesCard,
  spa_charges: SpaChargesCard,
};

/** One card. A loader that throws (rather than reporting a failure) still only fails its card. */
export async function DepartmentCard({ card, ...props }: CardProps & { card: DepartmentCardKey }) {
  const t = await words();
  return orFailed(t(`cards.${card}`), () => CARDS[card](props));
}

/** Runs one part of the page on its own: if it throws, that part says so and the rest stands. */
export async function orFailed(title: string, part: () => Promise<ReactNode>): Promise<ReactNode> {
  try {
    return await part();
  } catch (e) {
    if (isNextControlFlow(e)) throw e;
    console.error("department home part failed", e instanceof Error ? e.message : "");
    return <CardFailed title={title} />;
  }
}

/** Cards that take the full width from 640 px. */
export const WIDE_DEPARTMENT_CARDS: ReadonlySet<DepartmentCardKey> = new Set(["manage"]);
