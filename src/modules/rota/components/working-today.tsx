import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { Users } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/server";
import { listTeam } from "@/core/people";
import { can, type Workspace } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import { addDays, isoToLondonLocal, londonLocalToIso, londonToday, nowMs } from "@/core/time";
import { ShowMoreList } from "./show-more-list";
import { shiftStatus, type ShiftStatus } from "../shift-status";

/** How many people the card shows before "Show more". */
export const WORKING_TODAY_LIMIT = 6;

type Status = ShiftStatus;
const ORDER: Status[] = ["working", "notIn", "break", "later", "leave", "done"];
const TONE = {
  working: "success",
  notIn: "danger",
  break: "warning",
  later: "info",
  leave: "leave",
  done: "neutral",
} as const;
const DOT: Record<Status, string> = {
  working: "bg-success",
  notIn: "bg-danger",
  break: "bg-warning",
  later: "bg-info",
  leave: "bg-leave",
  done: "bg-muted-foreground",
};

/**
 * Today at the selected property: who is working, on a break, starting later,
 * on leave or finished. Breaks need Time & attendance; leave rows show what the
 * viewer may see (managers see the team's approved leave).
 */
export async function WorkingToday({ ws }: { ws: Workspace }) {
  const t = await getTranslations("rota.today");
  const { current } = await getCurrentProperty(ws);
  if (!current) return null;
  const supabase = await createClient();
  const today = londonToday();
  const from = londonLocalToIso(`${today}T00:00`)!;
  const to = londonLocalToIso(`${addDays(today, 1)}T00:00`)!;
  const org = ws.organisation.id;
  const timeOn = ws.enabledModules.has("time_attendance") && can(ws, "time.manage");
  const since = new Date(Date.parse(from) - 24 * 3600 * 1000).toISOString();
  const [{ data }, team, clocked, breaks, leave, types] = await Promise.all([
    supabase
      .from("shifts")
      .select("id, membership_id, starts_at, ends_at, role_label")
      .eq("organisation_id", org)
      .eq("location_id", current.id)
      .eq("status", "published")
      .lt("starts_at", to)
      .gt("ends_at", from)
      .order("starts_at"),
    listTeam(ws),
    timeOn
      ? supabase
          .from("time_entries")
          .select("id, shift_id, membership_id, clock_in_at, clock_out_at")
          .eq("organisation_id", org)
          .eq("location_id", current.id)
          // Anyone on the clock today, including overnight shifts that started
          // yesterday evening (clocked in before midnight, still working).
          .gte("clock_in_at", since)
          .lt("clock_in_at", to)
          .or(`clock_out_at.is.null,clock_out_at.gt.${from}`)
      : Promise.resolve({ data: [] as never[] }),
    timeOn
      ? supabase
          .from("time_breaks")
          .select("entry_id, started_at")
          .eq("organisation_id", org)
          .is("ended_at", null)
          .gte("started_at", since)
      : Promise.resolve({ data: [] as never[] }),
    supabase
      .from("leave_requests")
      .select("membership_id, leave_type_id")
      .eq("organisation_id", org)
      .eq("status", "approved")
      .lte("starts_on", today)
      .gte("ends_on", today),
    supabase.from("leave_types").select("id, name").eq("organisation_id", org),
  ]);
  const entryFor = (shiftId: string, membershipId: string | null) =>
    (clocked.data ?? []).find(
      (e) => e.shift_id === shiftId || (!e.shift_id && e.membership_id === membershipId),
    );
  const openBreak = new Map((breaks.data ?? []).map((b) => [b.entry_id, b.started_at]));
  const person = new Map(team.map((m) => [m.membershipId, m]));
  const here = (id: string) => {
    const p = person.get(id);
    return !!p && (p.locationIds.length === 0 || p.locationIds.includes(current.id));
  };
  const leaveName = new Map<string, string | null>();
  const typeName = new Map((types.data ?? []).map((x) => [x.id, x.name]));
  for (const l of leave.data ?? [])
    leaveName.set(l.membership_id, (l.leave_type_id && typeName.get(l.leave_type_id)) || null);
  const hhmm = (iso: string) => isoToLondonLocal(iso).slice(11, 16);
  const now = new Date(nowMs()).toISOString();

  type Row = {
    key: string;
    name: string;
    role: string | null;
    times: string | null;
    status: Status;
    badge: string;
  };
  const rows: Row[] = (data ?? []).map((s) => {
    const name = s.membership_id ? (person.get(s.membership_id)?.name ?? t("someone")) : t("open");
    const base = {
      key: s.id,
      name,
      role: s.role_label,
      times: `${hhmm(s.starts_at)}–${hhmm(s.ends_at)}`,
    };
    const e = timeOn && s.membership_id ? entryFor(s.id, s.membership_id) : undefined;
    const status = shiftStatus(s, {
      now,
      timeOn,
      onLeave: !!s.membership_id && leaveName.has(s.membership_id),
      entry: e,
      breakOpen: !!e && openBreak.has(e.id),
    });
    switch (status) {
      case "leave":
        return { ...base, status, badge: leaveName.get(s.membership_id!) ?? t("leave") };
      case "done":
        return {
          ...base,
          status,
          badge: e?.clock_out_at ? t("clockedOut", { time: hhmm(e.clock_out_at) }) : t("done"),
        };
      case "break":
        return { ...base, status, badge: t("breakSince", { time: hhmm(openBreak.get(e!.id)!) }) };
      case "working":
        return {
          ...base,
          status,
          badge: e ? t("clockedIn", { time: hhmm(e.clock_in_at) }) : t("now"),
        };
      case "later":
        return { ...base, status, badge: t("later") };
      case "notIn":
        return { ...base, status, badge: t("notIn") };
    }
  });
  // People on leave today who are not on the rota here.
  const rostered = new Set((data ?? []).map((s) => s.membership_id));
  for (const [id, type] of leaveName) {
    if (rostered.has(id) || !here(id)) continue;
    rows.push({
      key: `leave-${id}`,
      name: person.get(id)!.name,
      role: null,
      times: null,
      status: "leave",
      badge: type ?? t("leave"),
    });
  }
  rows.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
  const count = (st: Status) => rows.filter((r) => r.status === st).length;
  const onNow = count("working") + count("break") + count("notIn");
  const shiftCount = (data ?? []).length;
  const legend = (["working", "break", "later", "leave"] as const).filter((s) => count(s) > 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Users className="text-accent-text size-5" aria-hidden />
          {t("title")}
        </CardTitle>
        <CardDescription>{t("summary", { now: onNow, total: shiftCount })}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("none")}</p>
        ) : (
          <>
            {legend.length ? (
              <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label={t("legend")}>
                {legend.map((s) => (
                  <span key={s} className="flex items-center gap-1.5">
                    <span className={cn("size-2 rounded-full", DOT[s])} aria-hidden />
                    {t(`count.${s}`, { n: count(s) })}
                  </span>
                ))}
              </p>
            ) : null}
            <ShowMoreList
              limit={WORKING_TODAY_LIMIT}
              moreLabel={t("showMore", { n: rows.length - WORKING_TODAY_LIMIT })}
              lessLabel={t("showLess")}
              className="divide-border flex flex-col divide-y"
              items={rows.map((r) => ({
                key: r.key,
                node: (
                  <div
                    data-status={r.status}
                    className="flex items-center justify-between gap-3 py-2 text-sm"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className={cn("size-2 shrink-0 rounded-full", DOT[r.status])}
                        aria-hidden
                      />
                      <span className="min-w-0 truncate font-medium">
                        {r.name}
                        {r.role ? (
                          <span className="text-muted-foreground font-normal"> · {r.role}</span>
                        ) : null}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {r.times ? <span className="tabular-nums">{r.times}</span> : null}
                      <Badge tone={TONE[r.status]}>{r.badge}</Badge>
                    </span>
                  </div>
                ),
              }))}
            />
          </>
        )}
        <Link
          href={`/app/${ws.organisation.slug}/rota`}
          className="text-primary inline-flex min-h-11 items-center self-start text-sm font-semibold hover:underline"
        >
          {t("open_rota")}
        </Link>
      </CardContent>
    </Card>
  );
}
