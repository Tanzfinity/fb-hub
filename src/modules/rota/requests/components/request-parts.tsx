import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/feedback";
import { formatDate, formatDateTime } from "@/core/time";
import { STATUS_TONE } from "../logic";
import type { RequestItem } from "../data";

type T = Awaited<ReturnType<typeof getTranslations<"requests">>>;
type TW = Awaited<ReturnType<typeof getTranslations<"rota.weekdays">>>;

/** "20/12/2026 – 22/12/2026", "21/12/2026, 09:00–13:00", "Every Tuesday from 01/01/2027". */
export function whenText(r: RequestItem, t: T, tw: TW) {
  const times =
    r.startTime && r.endTime ? `${r.startTime.slice(0, 5)}–${r.endTime.slice(0, 5)}` : null;
  let dates: string;
  if (r.weekday !== null) {
    dates = t("when.weekly", { day: tw(String(r.weekday)) });
    if (r.startsOn && r.endsOn)
      dates += ` ${t("when.between", { from: formatDate(r.startsOn), to: formatDate(r.endsOn) })}`;
    else if (r.startsOn) dates += ` ${t("when.from", { from: formatDate(r.startsOn) })}`;
    else if (r.endsOn) dates += ` ${t("when.until", { to: formatDate(r.endsOn) })}`;
  } else {
    dates =
      r.startsOn === r.endsOn
        ? formatDate(r.startsOn)
        : `${formatDate(r.startsOn)} – ${formatDate(r.endsOn)}`;
  }
  const hours = r.hours !== null && times ? ` (${t("when.hours", { hours: r.hours })})` : "";
  return times
    ? `${dates}, ${times}${hours}`
    : r.kind === "unavailability"
      ? `${dates}, ${t("when.allDay")}`
      : dates;
}

/** Kind (leave type or Unavailability) and status, in words as well as colour. */
export function RequestBadges({ r, t }: { r: RequestItem; t: T }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Badge tone={r.kind === "leave" ? "leave" : "info"}>
        {r.kind === "leave" ? (r.typeName ?? t("kinds.leave")) : t("kinds.unavailability")}
      </Badge>
      <Badge tone={STATUS_TONE[r.status]}>{t(`status.${r.status}`)}</Badge>
    </span>
  );
}

/** The request's history, oldest first. Internal notes appear only where RLS returned them. */
export function RequestHistory({
  r,
  t,
  names,
  me,
}: {
  r: RequestItem;
  t: T;
  names: ReadonlyMap<string, string>;
  me: string;
}) {
  if (!r.events.length) return null;
  return (
    <details className="text-sm">
      <summary className="text-accent-text inline-flex min-h-11 cursor-pointer items-center font-semibold sm:min-h-9">
        {t("history.title", { n: r.events.length })}
      </summary>
      <ol className="border-border mt-2 flex flex-col gap-2 border-l-2 pl-3">
        {r.events.map((e) => (
          <li key={e.id} className="flex flex-col">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{t(`events.${e.event}`)}</span>
              {e.internal ? <Badge tone="neutral">{t("history.internal")}</Badge> : null}
            </span>
            <span className="text-muted-foreground text-xs">
              {formatDateTime(e.createdAt)}
              {e.actorMembershipId
                ? ` · ${
                    e.actorMembershipId === me
                      ? t("history.you")
                      : (names.get(e.actorMembershipId) ?? t("history.someone"))
                  }`
                : ""}
            </span>
            {e.note ? <span className="break-words">{e.note}</span> : null}
          </li>
        ))}
      </ol>
    </details>
  );
}
