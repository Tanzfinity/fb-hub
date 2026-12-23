import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { Clock } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { listTeam } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { can, type Workspace } from "@/core/tenancy";
import { isoToLondonLocal, londonLocalToIso, londonToday } from "@/core/time";

/** Today's clock-ins at the current property, latest first (time.manage). */
export async function ClockFeed({ ws }: { ws: Workspace }) {
  if (!ws.enabledModules.has("time_attendance") || !can(ws, "time.manage")) return null;
  const { current } = await getCurrentProperty(ws);
  if (!current) return null;
  const supabase = await createClient();
  const [{ data, error }, team] = await Promise.all([
    supabase
      .from("time_entries")
      .select("id, membership_id, clock_in_at, clock_out_at, shift_id")
      .eq("organisation_id", ws.organisation.id)
      .eq("location_id", current.id)
      .gte("clock_in_at", londonLocalToIso(`${londonToday()}T00:00`)!)
      .order("clock_in_at", { ascending: false })
      .limit(8),
    listTeam(ws),
  ]);
  const t = await getTranslations("app.dashboard.clockFeed");
  const name = new Map(team.map((m) => [m.membershipId, m.name]));
  const hhmm = (iso: string) => isoToLondonLocal(iso).slice(11, 16);
  return (
    <Card>
      <CardHeader className="flex-row items-center gap-3">
        <span className="bg-neutral-tint text-foreground flex size-10 items-center justify-center rounded-full">
          <Clock className="text-primary size-5" aria-hidden />
        </span>
        <CardTitle>{t("title")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        {error ? (
          <Alert tone="danger" live={false}>
            {t("loadFailed")}
          </Alert>
        ) : data?.length ? (
          <ul className="flex flex-col gap-1.5">
            {data.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-2">
                <span className="truncate">
                  <span className="font-semibold">{name.get(e.membership_id) ?? t("someone")}</span>
                  <span className="text-muted-foreground">
                    {" "}
                    {e.clock_out_at
                      ? t("inOut", { in: hhmm(e.clock_in_at), out: hhmm(e.clock_out_at) })
                      : t("inAt", { time: hhmm(e.clock_in_at) })}
                  </span>
                </span>
                {e.clock_out_at ? null : <Badge tone="success">{t("onShift")}</Badge>}
                {e.shift_id ? null : <Badge tone="warning">{t("noShift")}</Badge>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">{t("empty")}</p>
        )}
        <Link
          href={`/app/${ws.organisation.slug}/rota/timesheets`}
          className="text-primary inline-flex min-h-11 items-center self-start text-xs font-semibold hover:underline"
        >
          {t("open")}
        </Link>
      </CardContent>
    </Card>
  );
}
