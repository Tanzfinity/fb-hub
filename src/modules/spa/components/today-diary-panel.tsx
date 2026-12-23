import { getTranslations } from "next-intl/server";
import { CalendarDays, Sparkles } from "lucide-react";
import Link from "@/components/ui/link";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState, Skeleton } from "@/components/ui/feedback";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { cn } from "@/lib/utils";
import { can, type Workspace } from "@/core/tenancy";
import { formatClock, londonLocalToIso, londonToday, nowMs } from "@/core/time";
import {
  diaryHours,
  loadSpaDay,
  splitCancelled,
  type SpaDay,
  type SpaDayAppointment,
} from "../dept-day";
import {
  bookingTone,
  hasColumn,
  missesTherapist,
  type DiaryAppointment,
  type DiaryRoom,
} from "../diary";
import { ToneBadge } from "./booking-tone";
import { DiaryBoard, type DiaryBoardProps } from "./diary-board";
import { DiaryKey } from "./diary-grid";
import { DiaryViewSwitch } from "./diary-view-switch";

type Dept = { id: string; name: string };

/**
 * "Today's diary" for a spa: the first panel of its home page. A calendar by therapist or a list
 * (the better view for screen readers), each booking with its time, treatment, room, status in
 * words and the guest name the full diary already shows. On phones the calendar starts an hour
 * before now, with a link to the earlier bookings. Never any health answers.
 */
export async function TodayDiaryPanel({
  ws,
  locationId,
}: {
  ws: Workspace;
  dept: Dept;
  locationId: string;
}) {
  const now = nowMs();
  const day = londonToday(new Date(now));
  const loaded = await loadSpaDay(ws, locationId, day);
  if (loaded.error === "hidden") return null;
  const t = await getTranslations("spa.deptDay");
  const base = `/app/${ws.organisation.slug}/spa`;
  const diaryHref = `${base}/diary?${new URLSearchParams({ date: day, view: "day", by: "therapist" })}`;
  const linkClass =
    "text-accent-text inline-flex min-h-11 items-center text-sm font-semibold hover:underline";
  const full = (
    <Link href={diaryHref} className={linkClass}>
      {t("openDiary")}
    </Link>
  );
  const title = (
    <CardTitle id="dept-spa-today" className="flex items-center gap-2">
      <CalendarDays className="text-accent-text size-5" aria-hidden />
      {t("title")}
    </CardTitle>
  );
  if (!loaded.data) {
    return (
      <Card role="region" aria-labelledby="dept-spa-today">
        <CardHeader action={full}>{title}</CardHeader>
        <CardContent className="flex flex-col items-start gap-3">
          <Alert tone="danger" className="w-full">
            {t("loadFailed")}
          </Alert>
          {/* A plain link to this same page: it reloads everything and needs no script. */}
          <a href="" className={cn(buttonVariants({ variant: "secondary" }), "min-h-11")}>
            {t("tryAgain")}
          </a>
        </CardContent>
      </Card>
    );
  }

  const data = loaded.data;
  const { live, cancelled } = splitCancelled(data.appointments);
  const left = live.filter((a) => a.status !== "completed");

  // Who has a column: anyone with a booking or a shift; everyone when no shifts are planned at all.
  const busy = new Set(live.map((a) => a.therapist_id));
  const onRota = new Set((data.shifts ?? []).map((s) => s.therapistId));
  const shown = data.therapists.filter((p) => !onRota.size || onRota.has(p.id) || busy.has(p.id));
  const others = data.therapists.filter((p) => !shown.includes(p));
  const nameOf = (p: { name: string | null }) => p.name ?? t("nameUnknown");
  const unassigned = live.filter(missesTherapist).length;

  const { dayStart, dayEnd } = diaryHours(
    { ...data, blocks: data.blocks.filter((b) => hasColumn(b, "therapist", data.rooms)) },
    live,
  );
  // Phones start on the hour that is an hour before now, but never leave less than four hours.
  const phoneHour = Math.max(
    Number(dayStart.slice(0, 2)),
    Math.min(
      Number(formatClock(new Date(now).toISOString()).slice(0, 2)) - 1,
      Number(dayEnd.slice(0, 2)) - 4,
    ),
  );
  const phoneStart = `${String(phoneHour).padStart(2, "0")}:00`;
  const phoneFrom = Date.parse(londonLocalToIso(`${day}T${phoneStart}`)!);
  const over = (a: SpaDayAppointment) => Date.parse(a.ends_at) <= phoneFrom;
  const current = live.filter((a) => !over(a));
  const earlier = live.filter(over);

  // An archived room keeps the bookings it still has, under its own name.
  const formerRooms: DiaryRoom[] = [
    ...new Map(
      live.flatMap((a) =>
        a.room_id && !data.rooms.some((r) => r.id === a.room_id)
          ? [[a.room_id, a.roomName ?? t("nameUnknown")] as const]
          : [],
      ),
    ),
  ].map(([id, name]) => ({ id, name, kind: "other", capacity: 1, gone: true }));

  const board: Omit<DiaryBoardProps, "appointments" | "dayStart"> = {
    orgSlug: ws.organisation.slug,
    base,
    locationId,
    day,
    by: "therapist",
    variant: "panel",
    blocks: data.blocks,
    therapists: shown.map((p) => ({ id: p.id, name: nameOf(p) })),
    people: data.therapists.map((p) => ({ id: p.id, name: nameOf(p) })),
    rooms: [...data.rooms, ...formerRooms],
    treatments: data.treatments,
    openHours: data.openHours,
    closed: data.closed,
    dayEnd,
    headingLevel: 3,
    nowTime: formatClock(new Date(now).toISOString()),
    can: {
      book: can(ws, "spa.book"),
      block: can(ws, "spa.block"),
      manage: can(ws, "spa.manage"),
    },
  };
  const calendar = (
    <>
      <div className="flex flex-col gap-1 md:hidden">
        {earlier.length ? (
          <Link href={diaryHref} className={linkClass}>
            {t("earlier", { n: earlier.length })}
          </Link>
        ) : null}
        <DiaryBoard {...board} appointments={plain(current)} dayStart={phoneStart} />
      </div>
      <div className="hidden md:block">
        <DiaryBoard {...board} appointments={plain(live)} dayStart={dayStart} />
      </div>
      <div className="mt-3">
        <DiaryKey />
      </div>
    </>
  );
  const list = (
    <div className="flex flex-col gap-3">
      {earlier.length ? (
        <details>
          <summary className="text-accent-text min-h-11 cursor-pointer content-center text-sm font-semibold">
            {t("earlier", { n: earlier.length })}
          </summary>
          <Bookings base={base} list={earlier} label={t("earlierLabel")} />
        </details>
      ) : null}
      {current.length ? (
        <Bookings base={base} list={current} label={t("listLabel")} />
      ) : (
        <p className="text-muted-foreground text-sm">
          {live.length ? t("noneLeft") : t("noneToday")}
        </p>
      )}
    </div>
  );

  return (
    <Card role="region" aria-labelledby="dept-spa-today">
      <CardHeader action={full} className="pb-2">
        {title}
        <CardDescription>{t("summary", { total: live.length, left: left.length })}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {data.closed || data.openHours?.length === 0 ? (
          <p className="text-warning text-sm font-semibold">{t("closed")}</p>
        ) : null}
        {unassigned ? (
          <p className="text-warning text-sm font-semibold">{t("unassigned", { n: unassigned })}</p>
        ) : null}
        {live.length || shown.length ? (
          <DiaryViewSwitch
            label={t("viewLabel")}
            calendarLabel={t("calendar")}
            listLabel={t("list")}
            calendar={calendar}
            list={list}
          />
        ) : (
          <EmptyState icon={Sparkles} title={t("emptyTitle")} body={t("emptyBody")} />
        )}
        {cancelled.length ? (
          <details>
            <summary className="text-accent-text min-h-11 cursor-pointer content-center text-sm font-semibold">
              {t("cancelled", { n: cancelled.length })}
            </summary>
            <Bookings
              base={base}
              list={cancelled}
              label={t("cancelled", { n: cancelled.length })}
            />
          </details>
        ) : null}
        {shown.length ? (
          <Therapists
            data={data}
            shown={shown.map((p) => ({ id: p.id, name: nameOf(p) }))}
            others={others.map(nameOf)}
          />
        ) : null}
      </CardContent>
    </Card>
  );
}

/** Only what the board draws goes to the browser. */
const plain = (list: SpaDayAppointment[]): DiaryAppointment[] =>
  list.map((a) => ({
    id: a.id,
    starts_at: a.starts_at,
    ends_at: a.ends_at,
    status: a.status,
    source: a.source,
    clash: a.clash,
    therapist_id: a.therapist_id,
    room_id: a.room_id,
    treatment_id: a.treatment_id,
    unmapped_code: a.unmapped_code,
    guest_name: a.guest_name,
    booking_id: a.booking_id,
    turnover_minutes: a.turnover_minutes,
    confirmed: a.confirmed,
  }));

/** Bookings as 56 px rows: time and guest, then treatment, therapist, room and status in words. */
async function Bookings({
  base,
  list,
  label,
}: {
  base: string;
  list: SpaDayAppointment[];
  label: string;
}) {
  const t = await getTranslations("spa.deptDay");
  const td = await getTranslations("spa.diary");
  const tb = await getTranslations("spa.board");
  return (
    <ListRows label={label}>
      {list.map((a) => (
        <ListRow
          key={a.id}
          href={`${base}/appointments/${a.id}`}
          icon={CalendarDays}
          tone={a.clash ? "danger" : "accent"}
          fullTitle
          title={`${formatClock(a.starts_at)}–${formatClock(a.ends_at)} · ${a.guest_name ?? td("importedGuest")}`}
          meta={[
            a.clash ? td("clash") : null,
            a.treatment_id
              ? (a.treatmentName ?? t("treatmentUnknown"))
              : td("needsMapping", { code: a.unmapped_code ?? "" }),
            a.therapist_id
              ? (a.therapistName ?? t("nameUnknown"))
              : missesTherapist(a)
                ? td("noTherapist")
                : null,
            a.room_id ? (a.roomName ?? t("roomUnknown")) : td("noRoom"),
            a.source === "integration" ? td("imported") : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          trailing={<ToneBadge tone={bookingTone(a)} label={tb(`tone.${bookingTone(a)}`)} />}
        />
      ))}
    </ListRows>
  );
}

/** Each therapist's shift today in words, under the diary. */
async function Therapists({
  data,
  shown,
  others,
}: {
  data: SpaDay;
  shown: { id: string; name: string }[];
  others: string[];
}) {
  const t = await getTranslations("spa.deptDay");
  const shift = (id: string) => {
    if (data.onLeave.has(id)) return t("onLeave");
    const mine = (data.shifts ?? []).filter((s) => s.therapistId === id);
    const published = mine.filter((s) => !s.draft);
    if (published.length)
      return published
        .map((s) => t("shift", { from: formatClock(s.startsAt), to: formatClock(s.endsAt) }))
        .join(", ");
    return mine.length ? t("unpublished") : t("noShift");
  };
  return (
    <section aria-labelledby="dept-spa-shifts" className="flex flex-col gap-1">
      <h3 id="dept-spa-shifts" className="text-sm font-semibold">
        {t("shiftsTitle")}
      </h3>
      {data.shifts ? (
        <ul className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          {shown.map((p) => (
            <li key={p.id}>
              <span className="font-medium">{p.name}</span>{" "}
              <span className="text-muted-foreground tabular-nums">{shift(p.id)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground text-sm">{t("rotaHidden")}</p>
      )}
      {others.length ? (
        <p className="text-muted-foreground text-sm">
          {t("notShown", { names: others.join(", ") })}
        </p>
      ) : null}
    </section>
  );
}

/** The panel's place while it loads, at the calendar's real height so nothing jumps. */
export function TodayDiarySkeleton() {
  return (
    <Card aria-hidden data-skeleton="spa-diary">
      <CardHeader className="pb-2">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-5 w-56" />
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Skeleton className="h-11 w-44 rounded-full" />
        <Skeleton className="h-[60svh] w-full rounded-2xl md:h-[min(45rem,80svh)]" />
        <Skeleton className="h-20 w-2/3" />
      </CardContent>
    </Card>
  );
}
