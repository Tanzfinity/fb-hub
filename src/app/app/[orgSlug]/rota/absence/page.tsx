import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import { TableScroll } from "@/components/ui/table-scroll";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/data-table";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { addDays, formatDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("absence.report");
  return { title: t("title") };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const dayCount = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

type Row = {
  membership_id: string;
  full_name: string;
  leave_type_id: string;
  type_name: string;
  occurrences: number;
  days: number;
};

/**
 * Absence per person and type for a period (approved sickness, no-shows and other unplanned
 * absence). Managers see only people in departments they manage (enforced in SQL by
 * `absence_report`); there is deliberately no score.
 */
export default async function AbsenceReportPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/rota/absence">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "rota");
  if (!can(ws, "rota.manage")) notFound();
  const t = await getTranslations("absence.report");
  const today = londonToday();
  const from = typeof sp.from === "string" && DATE_RE.test(sp.from) ? sp.from : addDays(today, -89);
  const to = typeof sp.to === "string" && DATE_RE.test(sp.to) ? sp.to : today;
  const span = dayCount(from, to);
  const valid = span >= 1 && span <= 366;

  let rows: Row[] = [];
  let failed = false;
  if (valid) {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("absence_report", {
      p_org: ws.organisation.id,
      p_from: from,
      p_to: to,
    });
    failed = !!error;
    rows = [...((data ?? []) as Row[])].sort(
      (a, b) => a.full_name.localeCompare(b.full_name) || a.type_name.localeCompare(b.type_name),
    );
  }
  const people = new Map<string, { name: string; rows: Row[] }>();
  for (const r of rows) {
    const p = people.get(r.membership_id) ?? { name: r.full_name, rows: [] };
    p.rows.push(r);
    people.set(r.membership_id, p);
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        back={{ href: `/app/${ws.organisation.slug}/rota/leave`, label: t("back") }}
      />
      <Card>
        <CardHeader>
          <CardTitle>{t("period")}</CardTitle>
          <CardDescription>{t("scope")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <form method="get" className="grid gap-4 sm:grid-cols-3 sm:items-end">
            <Field id="from" label={t("from")}>
              <Input type="date" name="from" defaultValue={from} required />
            </Field>
            <Field id="to" label={t("to")}>
              <Input type="date" name="to" defaultValue={to} required />
            </Field>
            <Button type="submit">{t("show")}</Button>
          </form>
          {!valid ? <Alert tone="warning">{t("tooLong")}</Alert> : null}
          {failed ? <Alert tone="danger">{t("failed")}</Alert> : null}
          {valid && !failed && people.size === 0 ? <EmptyState title={t("empty")} /> : null}
          {people.size > 0 ? (
            <TableScroll>
              <Table className="min-w-[480px]">
                <caption className="sr-only">
                  {t("caption", { from: formatDate(from), to: formatDate(to) })}
                </caption>
                <TableHeader>
                  <tr>
                    <TableHead>{t("person")}</TableHead>
                    <TableHead>{t("type")}</TableHead>
                    <TableHead className="text-right">{t("occurrences")}</TableHead>
                    <TableHead className="text-right">{t("days")}</TableHead>
                  </tr>
                </TableHeader>
                <TableBody>
                  {[...people.entries()].map(([id, p]) =>
                    p.rows.map((r, i) => (
                      <TableRow key={`${id}-${r.leave_type_id}`}>
                        {i === 0 ? (
                          <TableCell rowSpan={p.rows.length} className="align-top font-medium">
                            {p.name}
                          </TableCell>
                        ) : null}
                        <TableCell>{r.type_name}</TableCell>
                        <TableCell className="text-right tabular-nums">{r.occurrences}</TableCell>
                        <TableCell className="text-right tabular-nums">{r.days}</TableCell>
                      </TableRow>
                    )),
                  )}
                </TableBody>
              </Table>
            </TableScroll>
          ) : null}
          <p className="text-muted-foreground text-sm">{t("privacy")}</p>
        </CardContent>
      </Card>
    </div>
  );
}
