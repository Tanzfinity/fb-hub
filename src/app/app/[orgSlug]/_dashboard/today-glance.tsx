import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { Alert } from "@/components/ui/feedback";
import { TintBox } from "@/components/ui/tint-box";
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

/** Four small figures for today: checks done, approvals, repairs and labour against budget. */
export async function TodayGlanceCard({ ctx }: { ctx: DashCtx }) {
  const { ws, scope, today } = ctx;
  const t = await getTranslations("app.dashboard.glance");
  const tc = await getTranslations("common");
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
      figure: pct === null ? tc("noData") : `${pct}%`,
      label: checks.data && checks.data.length === 0 ? t("noChecks") : t("checksDone"),
    });
  }
  if (approvals.error !== "hidden")
    items.push({
      key: "approvals",
      href: `${base}/approvals`,
      figure: approvals.data ?? "—",
      label: t("approvals"),
    });
  if (repairs.error !== "hidden")
    items.push({
      key: "repairs",
      href: `${base}/maintenance`,
      figure: repairs.data ?? "—",
      label: t("repairs"),
    });
  if (labour.error !== "hidden") {
    const l = labour.data;
    items.push({
      key: "labour",
      href: `${base}/rota`,
      figure: l?.kind === "shown" ? pounds(l.pence) : "—",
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
    <TintBox heading="h2" title={t("title")} tone="mauve">
      <ul aria-label={t("title")} className="divide-border border-border divide-y border-t">
        {items.map((i) => (
          <li key={i.key}>
            <Link
              href={i.href}
              className="hover:bg-surface-muted flex min-h-11 items-center justify-between gap-3 px-5 py-2.5 focus-visible:outline-offset-[-3px]"
            >
              <span>{i.label}</span>
              <span className="shrink-0 font-bold tabular-nums">{i.figure}</span>
            </Link>
          </li>
        ))}
      </ul>
      {failed ? (
        <div className="border-border border-t px-5 py-3">
          <Alert tone="warning">{t("someFailed")}</Alert>
        </div>
      ) : null}
    </TintBox>
  );
}
