import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Users } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { listTeam } from "@/core/people";
import { can, type Workspace } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import { addDays, isoToLondonLocal, londonLocalToIso, londonToday, nowMs } from "@/core/time";

/** Today's published shifts at the selected property: on now, later and finished. */
export async function WorkingToday({ ws }: { ws: Workspace }) {
  const t = await getTranslations("rota.today");
  const { current } = await getCurrentProperty(ws);
  if (!current) return null;
  const supabase = await createClient();
  const today = londonToday();
  const from = londonLocalToIso(`${today}T00:00`)!;
  const to = londonLocalToIso(`${addDays(today, 1)}T00:00`)!;
  const timeOn = ws.enabledModules.has("time_attendance") && can(ws, "time.manage");
  const [{ data }, team, clocked] = await Promise.all([
    supabase
      .from("shifts")
      .select("id, membership_id, starts_at, ends_at, role_label")
      .eq("organisation_id", ws.organisation.id)
      .eq("location_id", current.id)
      .eq("status", "published")
      .lt("starts_at", to)
      .gt("ends_at", from)
      .order("starts_at"),
    listTeam(ws),
    timeOn
      ? supabase
          .from("time_entries")
          .select("shift_id, membership_id, clock_in_at, clock_out_at")
          .eq("organisation_id", ws.organisation.id)
          .eq("location_id", current.id)
          .gte("clock_in_at", from)
          .lt("clock_in_at", to)
      : Promise.resolve({ data: [] as never[] }),
  ]);
  const entryFor = (shiftId: string, membershipId: string | null) =>
    (clocked.data ?? []).find(
      (e) => e.shift_id === shiftId || (!e.shift_id && e.membership_id === membershipId),
    );
  const name = new Map(team.map((m) => [m.membershipId, m.name]));
  const now = new Date(nowMs()).toISOString();
  const rows = (data ?? []).map((s) => ({
    ...s,
    state: s.starts_at <= now && s.ends_at > now ? "now" : s.starts_at > now ? "later" : "done",
  }));
  const onNow = rows.filter((r) => r.state === "now").length;
  const hhmm = (iso: string) => isoToLondonLocal(iso).slice(11, 16);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Users className="text-accent-text size-5" aria-hidden />
          {t("title")}
        </CardTitle>
        <CardDescription>{t("summary", { now: onNow, total: rows.length })}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("none")}</p>
        ) : (
          <ul className="divide-border flex flex-col divide-y">
            {rows.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0 truncate font-medium">
                  {r.membership_id ? (name.get(r.membership_id) ?? t("someone")) : t("open")}
                  {r.role_label ? (
                    <span className="text-muted-foreground font-normal"> · {r.role_label}</span>
                  ) : null}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="tabular-nums">
                    {hhmm(r.starts_at)}–{hhmm(r.ends_at)}
                  </span>
                  {timeOn && r.membership_id ? (
                    (() => {
                      const e = entryFor(r.id, r.membership_id);
                      if (e)
                        return (
                          <Badge tone={e.clock_out_at ? "neutral" : "success"}>
                            {e.clock_out_at
                              ? t("clockedOut", { time: hhmm(e.clock_out_at) })
                              : t("clockedIn", { time: hhmm(e.clock_in_at) })}
                          </Badge>
                        );
                      return r.state === "later" ? (
                        <Badge tone="neutral">{t(r.state)}</Badge>
                      ) : (
                        <Badge tone="danger">{t("notIn")}</Badge>
                      );
                    })()
                  ) : (
                    <Badge tone={r.state === "now" ? "success" : "neutral"}>{t(r.state)}</Badge>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        <Link
          href={`/app/${ws.organisation.slug}/rota`}
          className="text-primary self-start text-sm font-semibold hover:underline"
        >
          {t("open_rota")}
        </Link>
      </CardContent>
    </Card>
  );
}
