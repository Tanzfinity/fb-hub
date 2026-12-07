import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Gauge } from "@/components/charts/gauge";
import type { DashCtx } from "./registry";
import { loadApprovals, loadChecksToday, loadLabour, loadRepairsOpen } from "./data";
import { checksPercent } from "./shape";

/** Whole pounds ("£610"), as the tile has room for. */
const pounds = (pence: number) =>
  new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    maximumFractionDigits: 0,
  }).format(pence / 100);

const disc =
  "bg-primary text-primary-foreground ring-surface-muted flex size-12 items-center justify-center rounded-full text-base font-bold tabular-nums ring-[5px]";

/** Four small figures for today: checks done, approvals, repairs and labour against budget. */
export async function TodayGlanceCard({ ctx }: { ctx: DashCtx }) {
  const { ws, scope, today } = ctx;
  const t = await getTranslations("app.dashboard.glance");
  const tc = await getTranslations("app.dashboard.charts");
  const base = `/app/${ws.organisation.slug}`;
  const [checks, approvals, repairs, labour] = await Promise.all([
    loadChecksToday(ws, scope),
    loadApprovals(ws),
    loadRepairsOpen(ws, scope),
    loadLabour(ws, scope, today),
  ]);
  const failed = [checks, approvals, repairs, labour].some((r) => r.error === "failed");

  const items: { key: string; href: string; figure: React.ReactNode; label: string }[] = [];
  if (checks.error !== "hidden") {
    const pct = checks.data ? checksPercent(checks.data) : null;
    items.push({
      key: "checks",
      href: `${base}/checklists`,
      figure: <Gauge value={pct} label={t("checksDone")} noDataLabel={tc("noData")} size={56} />,
      label: checks.data && checks.data.length === 0 ? t("noChecks") : t("checksDone"),
    });
  }
  if (approvals.error !== "hidden")
    items.push({
      key: "approvals",
      href: `${base}/approvals`,
      figure: <span className={disc}>{approvals.data ?? "—"}</span>,
      label: t("approvals"),
    });
  if (repairs.error !== "hidden")
    items.push({
      key: "repairs",
      href: `${base}/maintenance`,
      figure: <span className={disc}>{repairs.data ?? "—"}</span>,
      label: t("repairs"),
    });
  if (labour.error !== "hidden") {
    const l = labour.data;
    items.push({
      key: "labour",
      href: `${base}/rota`,
      figure: (
        <span className="flex h-14 items-center text-lg font-bold tabular-nums">
          {l?.kind === "shown" ? pounds(l.pence) : "—"}
        </span>
      ),
      label:
        l?.kind === "chooseProperty"
          ? t("chooseProperty")
          : l?.kind === "shown" && l.budgetPence !== null
            ? t("labourOf", { budget: pounds(l.budgetPence) })
            : l?.kind === "shown"
              ? t("noBudget")
              : t("loadFailed"),
    });
  }
  if (items.length === 0) return null;

  return (
    <Card className="h-full">
      <CardHeader className="pb-3">
        <CardTitle className="text-sm">{t("title")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <ul
          aria-label={t("title")}
          className="grid grid-cols-2 gap-x-1.5 gap-y-4 min-[420px]:grid-cols-4"
        >
          {items.map((i) => (
            <li key={i.key} className="min-w-0">
              <Link
                href={i.href}
                className="hover:bg-surface-muted/60 flex h-full flex-col items-center gap-2 rounded-md px-1 py-1 text-center"
              >
                <span className="flex h-14 items-center">{i.figure}</span>
                <span className="text-muted-foreground text-xs leading-snug text-balance">
                  {i.label}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        {failed ? <Alert tone="warning">{t("someFailed")}</Alert> : null}
      </CardContent>
    </Card>
  );
}
