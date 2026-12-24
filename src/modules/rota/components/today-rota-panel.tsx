import { getTranslations } from "next-intl/server";
import { CalendarClock, TriangleAlert } from "lucide-react";
import Link from "@/components/ui/link";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge, EmptyState, Skeleton } from "@/components/ui/feedback";
import { cn } from "@/lib/utils";
import { can, type Workspace } from "@/core/tenancy";
import { formatClock, londonToday, nowMs } from "@/core/time";
import {
  breakPlan,
  coverGaps,
  loadDeptRotaDay,
  rotaRows,
  timelineSpan,
  type DeptRotaRow,
  type ShiftState,
} from "../dept-day";
import { ShowMoreList } from "./show-more-list";

/** How many shifts and gaps the panel shows before "Show more". */
export const ROTA_ROWS = 8;
const GAP_ROWS = 5;

const TONE = { now: "success", next: "info", later: "neutral", finished: "neutral" } as const;
const BAR: Record<ShiftState, string> = {
  now: "bg-primary",
  next: "bg-info",
  later: "bg-info",
  finished: "bg-muted-foreground",
};
/** Times, person, timeline, state: the same columns for the hours row and every shift. */
const COLUMNS =
  "md:grid md:grid-cols-[6.5rem_minmax(0,15rem)_minmax(0,1fr)_5rem] md:items-center md:gap-4";

type Dept = { id: string; name: string; location_id: string | null };

/**
 * "Today's rota" for one department: the first panel of its home page. A list on phones; from
 * 768 px each row also has a bar on a shared time scale (decorative: the times are in words).
 * Shows planned times, not clocking, and never pay.
 */
export async function TodayRotaPanel({ ws, dept }: { ws: Workspace; dept: Dept }) {
  const now = nowMs();
  const day = londonToday(new Date(now));
  const loaded = await loadDeptRotaDay(ws, dept.id, dept.location_id, day);
  if (loaded.error === "hidden") return null;
  const t = await getTranslations("rota.deptDay");
  const base = `/app/${ws.organisation.slug}/rota`;
  const full = (
    <Link
      href={`${base}?${new URLSearchParams({ view: "day", day, dept: dept.id })}`}
      className="text-accent-text inline-flex min-h-11 items-center text-sm font-semibold hover:underline"
    >
      {t("openRota")}
    </Link>
  );
  const title = (
    <CardTitle id="dept-rota-today" className="flex items-center gap-2">
      <CalendarClock className="text-accent-text size-5" aria-hidden />
      {t("title")}
    </CardTitle>
  );
  if (!loaded.data) {
    return (
      <Card className="rota-classic" role="region" aria-labelledby="dept-rota-today">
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
  const rows = rotaRows(data, now);
  const people = (list: DeptRotaRow[]) => new Set(list.flatMap((r) => r.membershipId ?? [])).size;
  const span = rows.length ? timelineSpan(rows, day) : null;
  const manages = can(ws, "rota.manage");
  // Only a business-wide department mixes properties, so only then is the property named.
  const place = (id: string) =>
    dept.location_id ? null : (ws.locations?.find((l) => l.id === id)?.name ?? null);
  const gaps = [
    ...rows
      .filter((r) => !r.membershipId && r.state !== "finished")
      .map((r) => ({
        key: r.id,
        at: Date.parse(r.startsAt),
        text: t("openGap", { from: formatClock(r.startsAt), to: formatClock(r.endsAt) }),
        meta: [r.roleLabel, place(r.locationId)],
      })),
    ...coverGaps(data, now).map((g) => ({
      key: `${g.levelId}-${g.from}`,
      at: Date.parse(g.from),
      text: t("coverGap", { short: g.short, from: formatClock(g.from), to: formatClock(g.to) }),
      meta: [g.roleLabel, place(g.locationId), g.open ? t("wouldHelp", { open: g.open }) : null],
    })),
  ].sort((a, b) => a.at - b.at || a.key.localeCompare(b.key));

  return (
    <Card className="rota-classic" role="region" aria-labelledby="dept-rota-today">
      <CardHeader action={full} className="pb-2">
        {title}
        <CardDescription>
          {t("summary", {
            now: people(rows.filter((r) => r.state === "now")),
            total: people(rows),
          })}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {rows.length === 0 ? (
          <EmptyState
            icon={CalendarClock}
            title={t("empty")}
            body={t("emptyBody", { department: dept.name })}
          />
        ) : (
          <div className="flex flex-col">
            {rows.every((r) => r.state === "finished") ? (
              <p className="text-muted-foreground pb-2 text-sm">{t("allFinished")}</p>
            ) : null}
            <Hours span={span!} />
            <ShowMoreList
              limit={ROTA_ROWS}
              moreLabel={t("showMore", { n: rows.length - ROTA_ROWS })}
              lessLabel={t("showLess")}
              className="divide-border divide-y"
              items={rows.map((r) => {
                const b = breakPlan(r);
                const meta = [
                  r.roleLabel ?? t("noRole"),
                  place(r.locationId),
                  r.training ? t("training") : null,
                  b.kind === "timed"
                    ? t("break.timed", { at: b.at, minutes: b.minutes })
                    : b.kind === "untimed"
                      ? t("break.untimed", { minutes: b.minutes })
                      : t("break.none"),
                  r.startedYesterday ? t("yesterday") : null,
                ].filter(Boolean);
                const unpublished = r.draft ? t("draft") : r.changed ? t("changed") : null;
                const body = (
                  <>
                    <span className="w-24 shrink-0 text-sm font-semibold tabular-nums md:w-auto">
                      {formatClock(r.startsAt)}–{formatClock(r.endsAt)}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span
                        className={cn(
                          "text-sm font-medium break-words",
                          !r.membershipId && "text-warning",
                        )}
                      >
                        {r.membershipId ? (r.name ?? t("nameUnknown")) : t("openShift")}
                      </span>
                      <span className="text-muted-foreground text-xs">{meta.join(" · ")}</span>
                      {unpublished ? (
                        <span className="text-warning text-xs font-semibold">{unpublished}</span>
                      ) : null}
                    </span>
                    <Bar row={r} span={span!} now={now} />
                    <Badge tone={TONE[r.state]} className="md:justify-self-end">
                      {t(`state.${r.state}`)}
                    </Badge>
                  </>
                );
                const className = cn("flex min-h-11 items-center gap-3 py-2", COLUMNS);
                return {
                  key: r.id,
                  node: manages ? (
                    <Link
                      href={`${base}/shifts/${r.id}`}
                      className={cn(className, "hover:bg-surface-muted rounded-md")}
                    >
                      {body}
                    </Link>
                  ) : (
                    <div className={className}>{body}</div>
                  ),
                };
              })}
            />
          </div>
        )}

        <section aria-labelledby="dept-rota-gaps" className="flex flex-col gap-2">
          <h3 id="dept-rota-gaps" className="text-sm font-semibold">
            {t("gapsTitle")}
          </h3>
          {gaps.length ? (
            <ul className="flex flex-col gap-1">
              {gaps.slice(0, GAP_ROWS).map((g) => (
                <li key={g.key} className="flex items-start gap-2 text-sm">
                  <TriangleAlert className="text-warning mt-0.5 size-4 shrink-0" aria-hidden />
                  <span>
                    <span className="font-medium">{g.text}</span>
                    {g.meta.filter(Boolean).map((m) => ` · ${m}`)}
                  </span>
                </li>
              ))}
              {gaps.length > GAP_ROWS ? (
                <li className="text-muted-foreground text-sm">
                  {t("moreGaps", { n: gaps.length - GAP_ROWS })}
                </li>
              ) : null}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">
              {data.levels?.length ? t("noGaps") : t("noOpenShifts")}
            </p>
          )}
          {data.levels?.length ? null : (
            <p className="text-muted-foreground text-sm">
              {data.levels ? t("noLevels") : t("levelsHidden")}
            </p>
          )}
          {data.noDepartment ? (
            <p className="text-muted-foreground text-sm">
              {t("noDepartment", { n: data.noDepartment })}
            </p>
          ) : null}
        </section>
      </CardContent>
    </Card>
  );
}

type Span = { from: number; to: number };
const percent = (ms: number, s: Span) =>
  Math.min(100, Math.max(0, ((ms - s.from) / (s.to - s.from)) * 100));

/** The hours above the bars (from 768 px). Decorative: every row says its times. */
function Hours({ span }: { span: Span }) {
  const hours = Math.round((span.to - span.from) / 3600_000);
  const step = hours > 12 ? 4 : 2;
  const marks = Array.from({ length: Math.ceil(hours / step) }, (_, i) => i * step);
  return (
    <div aria-hidden className={cn("hidden", COLUMNS)}>
      <span />
      <span />
      <span className="text-muted-foreground relative h-5 text-xs tabular-nums">
        {marks.map((h) => {
          const at = span.from + h * 3600_000;
          return (
            <span key={h} className="absolute" style={{ left: `${percent(at, span)}%` }}>
              {formatClock(new Date(at).toISOString())}
            </span>
          );
        })}
      </span>
      <span />
    </div>
  );
}

function Bar({ row, span, now }: { row: DeptRotaRow; span: Span; now: number }) {
  const left = percent(Date.parse(row.startsAt), span);
  const right = percent(Date.parse(row.endsAt), span);
  return (
    <span aria-hidden className="bg-chart-track relative hidden h-3 rounded-full md:block">
      <span
        className={cn(
          "absolute inset-y-0 rounded-full",
          row.membershipId ? BAR[row.state] : "border-warning border-2 border-dashed",
        )}
        style={{ left: `${left}%`, width: `${right - left}%` }}
      />
      {now >= span.from && now <= span.to ? (
        <span
          className="bg-foreground absolute -inset-y-1 w-0.5"
          style={{ left: `${percent(now, span)}%` }}
        />
      ) : null}
    </span>
  );
}

/** The panel's place while it loads, at the height of a usual day so nothing jumps. */
export function TodayRotaSkeleton() {
  return (
    <Card aria-hidden data-skeleton="rota">
      <CardHeader className="pb-2">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-5 w-56" />
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-16 w-full md:h-12" />
        ))}
        <Skeleton className="mt-2 h-28 w-2/3" />
      </CardContent>
    </Card>
  );
}
