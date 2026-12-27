import { getTranslations } from "next-intl/server";
import { TriangleAlert } from "lucide-react";
import { bar3d } from "@/components/charts/bar3d";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { HourStaffing } from "../planning";

const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;

/**
 * People on duty each hour against the staffing level needed (managers only).
 * Bars are on duty; the dark tick is the level needed. A table gives the same numbers.
 */
export async function StaffingChart({ rows }: { rows: HourStaffing[] }) {
  const t = await getTranslations("rota.staffing");
  const active = rows.filter((r) => r.onDuty || r.needed);
  if (!active.length) return null;
  const from = Math.min(7, active[0].hour);
  const to = Math.max(22, active[active.length - 1].hour);
  const shown = rows.filter((r) => r.hour >= from && r.hour <= to);
  const max = Math.max(1, ...shown.map((r) => Math.max(r.onDuty, r.needed)));
  const short = shown.filter((r) => r.onDuty < r.needed).length;
  const pct = (n: number) => `${(n / max) * 100}%`;

  return (
    <Card raised={false} className="rota-shape">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{t("title")}</CardTitle>
        <CardDescription>{short ? t("short", { count: short }) : t("covered")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <ul className="text-muted-foreground flex gap-4 text-xs" aria-hidden>
          <li className="flex items-center gap-1.5">
            <span className="bg-primary size-3 rounded-sm" />
            {t("onDuty")}
          </li>
          <li className="flex items-center gap-1.5">
            <span className="bg-foreground h-0.5 w-3" />
            {t("needed")}
          </li>
        </ul>
        <div
          className="border-border flex h-36 items-end gap-0.5 border-b"
          role="img"
          aria-label={t("chartLabel", { short })}
        >
          {shown.map((r) => (
            <div
              key={r.hour}
              className="group relative flex h-full min-w-0 flex-1 items-end"
              title={t("tooltip", { time: hh(r.hour), onDuty: r.onDuty, needed: r.needed })}
            >
              <div
                data-bar3d={bar3d(r.onDuty)}
                className="bg-primary relative w-full rounded-t"
                style={{ height: pct(r.onDuty) }}
              />
              {r.needed ? (
                <div
                  className="bg-foreground absolute inset-x-0 h-0.5"
                  style={{ bottom: pct(r.needed) }}
                />
              ) : null}
            </div>
          ))}
        </div>
        <div className="flex gap-0.5 text-[10px] leading-none" aria-hidden>
          {shown.map((r) => (
            <div key={r.hour} className="flex min-w-0 flex-1 flex-col items-center gap-1">
              <span className="text-muted-foreground">{r.hour % 2 === 0 ? r.hour : ""}</span>
              {r.onDuty < r.needed ? <TriangleAlert className="text-warning size-3" /> : null}
            </div>
          ))}
        </div>
        <details className="text-sm">
          <summary className="text-primary cursor-pointer font-semibold">{t("asTable")}</summary>
          <table className="mt-2 w-full text-left text-sm">
            <thead>
              <tr className="text-muted-foreground">
                <th className="py-1 font-medium">{t("time")}</th>
                <th className="py-1 font-medium">{t("onDuty")}</th>
                <th className="py-1 font-medium">{t("needed")}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.hour} className="border-border border-t">
                  <td className="py-1">{hh(r.hour)}</td>
                  <td className="py-1">{r.onDuty}</td>
                  <td className="py-1">
                    {r.needed || "—"}
                    {r.onDuty < r.needed ? ` · ${t("shortBy", { n: r.needed - r.onDuty })}` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </CardContent>
    </Card>
  );
}
