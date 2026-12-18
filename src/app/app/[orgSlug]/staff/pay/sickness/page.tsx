import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { TableScroll } from "@/components/ui/table-scroll";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/data-table";
import { formatPence } from "@/core/money";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatLongDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import {
  defaultSicknessPeriod,
  groupByMonth,
  toSicknessRows,
  totalSickness,
} from "@/modules/hr/sickness-cost";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.sickness");
  return { title: t("title") };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const dayCount = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
const hoursText = (minutes: number) => (minutes / 60).toFixed(1);
const monthName = (month: string) =>
  new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month}T00:00:00Z`),
  );

/**
 * Sickness cost per month and site: Statutory Sick Pay (estimate) and the cost of covering shifts.
 * Pay figures, so pay.manage after two-step sign-in (checked again in `sickness_cost`).
 */
export default async function SicknessCostPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/staff/pay/sickness">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  requireModule(ws, "hr_pay");
  requireModule(ws, "rota");
  if (!can(ws, "pay.manage")) notFound();
  const t = await getTranslations("hr.sickness");
  const tp = await getTranslations("hr.payPage");
  const base = `/app/${ws.organisation.slug}/staff/pay`;
  const self = `${base}/sickness`;

  const header = (
    <PageHeader
      kicker={formatLongDate(new Date())}
      eyebrow={tp("eyebrow")}
      title={t("title")}
      description={t("description")}
      back={{ href: base, label: tp("title") }}
    />
  );
  if (ws.user.aal !== "aal2") {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
        {header}
        <MfaRequired next={self} />
      </div>
    );
  }

  const def = defaultSicknessPeriod(londonToday());
  const from = typeof sp.from === "string" && DATE_RE.test(sp.from) ? sp.from : def.from;
  const to = typeof sp.to === "string" && DATE_RE.test(sp.to) ? sp.to : def.to;
  const span = dayCount(from, to);
  const valid = span >= 1 && span <= 366;

  const supabase = await createClient();
  const [{ properties }, result] = await Promise.all([
    getCurrentProperty(ws),
    valid
      ? supabase.rpc("sickness_cost", { p_org: ws.organisation.id, p_from: from, p_to: to })
      : Promise.resolve(null),
  ]);
  const failed = !!result?.error;
  const rows = toSicknessRows(result?.data ?? []);
  const months = groupByMonth(rows);
  const totals = totalSickness(rows);
  const siteName = (id: string | null) =>
    (id && properties.find((p) => p.id === id)?.name) || t("noSite");

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      {header}
      <Alert tone="info">{t("note")}</Alert>

      <form method="get" className="flex flex-wrap items-end gap-3">
        <Field id="from" label={t("from")}>
          <Input id="from" name="from" type="date" defaultValue={from} required />
        </Field>
        <Field id="to" label={t("to")}>
          <Input id="to" name="to" type="date" defaultValue={to} required />
        </Field>
        <Button type="submit">{t("show")}</Button>
      </form>

      {!valid ? (
        <Alert tone="warning">{t("badPeriod")}</Alert>
      ) : failed ? (
        <Alert tone="warning">{t("loadFailed")}</Alert>
      ) : rows.length === 0 ? (
        <EmptyState title={t("empty", { start: formatDate(from), end: formatDate(to) })} />
      ) : (
        <>
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="border-border rounded-md border p-3">
              <dt className="text-muted-foreground text-xs">{t("totalCost")}</dt>
              <dd className="text-lg font-semibold tabular-nums">
                {formatPence(totals.totalPence)}
              </dd>
            </div>
            <div className="border-border rounded-md border p-3">
              <dt className="text-muted-foreground text-xs">{t("sspTotal")}</dt>
              <dd className="text-lg font-semibold tabular-nums">{formatPence(totals.sspPence)}</dd>
            </div>
            <div className="border-border rounded-md border p-3">
              <dt className="text-muted-foreground text-xs">{t("coverTotal")}</dt>
              <dd className="text-lg font-semibold tabular-nums">
                {formatPence(totals.coverPence)}
              </dd>
            </div>
            <div className="border-border rounded-md border p-3">
              <dt className="text-muted-foreground text-xs">{t("sickDays")}</dt>
              <dd className="text-lg font-semibold tabular-nums">{totals.sickDays}</dd>
            </div>
          </dl>

          {totals.sspUnknown > 0 && (
            <Alert tone="warning">{t("sspUnknown", { count: totals.sspUnknown })}</Alert>
          )}
          {totals.coverUncosted > 0 && (
            <Alert tone="warning">{t("coverUncosted", { count: totals.coverUncosted })}</Alert>
          )}
          {totals.uncoveredShifts > 0 && (
            <Alert tone="warning">{t("notCoveredHint", { count: totals.uncoveredShifts })}</Alert>
          )}

          <Card>
            <CardHeader>
              <CardTitle>{t("byMonth")}</CardTitle>
              <CardDescription>{t("byMonthHint")}</CardDescription>
            </CardHeader>
            <CardContent>
              <TableScroll>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("month")}</TableHead>
                      <TableHead>{t("site")}</TableHead>
                      <TableHead className="text-right">{t("people")}</TableHead>
                      <TableHead className="text-right">{t("sickDays")}</TableHead>
                      <TableHead className="text-right">{t("ssp")}</TableHead>
                      <TableHead className="text-right">{t("coverShifts")}</TableHead>
                      <TableHead className="text-right">{t("coverHours")}</TableHead>
                      <TableHead className="text-right">{t("cover")}</TableHead>
                      <TableHead className="text-right">{t("notCovered")}</TableHead>
                      <TableHead className="text-right">{t("total")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {months.map((m) => (
                      <MonthRows
                        key={m.month}
                        m={m}
                        name={monthName(m.month)}
                        siteName={siteName}
                        t={t}
                      />
                    ))}
                  </TableBody>
                </Table>
              </TableScroll>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

type Month = ReturnType<typeof groupByMonth>[number];

function MonthRows({
  m,
  name,
  siteName,
  t,
}: {
  m: Month;
  name: string;
  siteName: (id: string | null) => string;
  t: Awaited<ReturnType<typeof getTranslations<"hr.sickness">>>;
}) {
  return (
    <>
      {m.rows.map((r) => (
        <TableRow key={`${r.month}-${r.locationId ?? "none"}`}>
          <TableCell>{name}</TableCell>
          <TableCell>{siteName(r.locationId)}</TableCell>
          <TableCell className="text-right tabular-nums">{r.people}</TableCell>
          <TableCell className="text-right tabular-nums">{r.sickDays}</TableCell>
          <TableCell className="text-right tabular-nums">{formatPence(r.sspPence)}</TableCell>
          <TableCell className="text-right tabular-nums">{r.coveredShifts}</TableCell>
          <TableCell className="text-right tabular-nums">{hoursText(r.coverMinutes)}</TableCell>
          <TableCell className="text-right tabular-nums">{formatPence(r.coverPence)}</TableCell>
          <TableCell className="text-right tabular-nums">{r.uncoveredShifts}</TableCell>
          <TableCell className="text-right font-semibold tabular-nums">
            {formatPence(r.sspPence + r.coverPence)}
          </TableCell>
        </TableRow>
      ))}
      {m.rows.length > 1 && (
        <TableRow>
          <TableCell colSpan={3} className="font-semibold">
            {t("monthTotal", { month: name })}
          </TableCell>
          <TableCell className="text-right font-semibold tabular-nums">
            {m.total.sickDays}
          </TableCell>
          <TableCell className="text-right font-semibold tabular-nums">
            {formatPence(m.total.sspPence)}
          </TableCell>
          <TableCell className="text-right font-semibold tabular-nums">
            {m.total.coveredShifts}
          </TableCell>
          <TableCell className="text-right font-semibold tabular-nums">
            {hoursText(m.total.coverMinutes)}
          </TableCell>
          <TableCell className="text-right font-semibold tabular-nums">
            {formatPence(m.total.coverPence)}
          </TableCell>
          <TableCell className="text-right font-semibold tabular-nums">
            {m.total.uncoveredShifts}
          </TableCell>
          <TableCell className="text-right font-semibold tabular-nums">
            {formatPence(m.total.totalPence)}
          </TableCell>
        </TableRow>
      )}
    </>
  );
}
