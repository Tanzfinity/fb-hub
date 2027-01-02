import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Button } from "@/components/ui/button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/data-table";
import { Alert } from "@/components/ui/feedback";
import { BoxBody } from "@/components/ui/open-row";
import { TableScroll } from "@/components/ui/table-scroll";
import { TintBox } from "@/components/ui/tint-box";
import { columnsLeftOut } from "@/core/integrations/payroll/columns";
import { formatPence } from "@/core/money";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { takeBackPayRun } from "@/modules/hr/pay-run-actions";
import type { PayLayout } from "@/modules/hr/pay-run";
import {
  payrollCells,
  payrollColumns,
  payrollTotals,
  unplacedFigures,
} from "@/modules/hr/payroll-file";
import { payrollRow } from "@/modules/hr/payroll-row";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.payRun");
  return { title: t("title") };
}

type Kept = {
  id: string;
  from: string;
  to: string;
  state: "made" | "replaced" | "taken_back";
  made_at: string;
  made_by: string | null;
  downloaded_at: string | null;
  replaced_by: string | null;
  rows: Parameters<typeof payrollRow>[0][];
  changed: string[];
};

/** One payroll file, as it was on the day it was made. */
export default async function PayFilePage({
  params,
}: PageProps<"/app/[orgSlug]/staff/pay/file/[id]">) {
  const { orgSlug, id } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  requireModule(ws, "hr_pay");
  if (!can(ws, "pay.manage") || !/^[0-9a-f-]{36}$/.test(id)) notFound();
  const t = await getTranslations("hr.payRun");
  const tp = await getTranslations("hr.payroll");
  const slug = ws.organisation.slug;
  const self = `/app/${slug}/staff/pay`;
  const back = { href: `${self}?view=payroll`, label: t("back") };
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} back={back} />
        <MfaRequired next={`${self}/file/${id}`} />
      </div>
    );
  const supabase = await createClient();
  const [res, layoutRes] = await Promise.all([
    supabase.rpc("pay_run", { p_id: id }),
    supabase.rpc("pay_file_layout", { p_org: ws.organisation.id }),
  ]);
  if (res.error?.code === "P0002" || res.error?.code === "42501") notFound();
  if (res.error || layoutRes.error)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} back={back} />
        <Alert tone="danger">{t("failed")}</Alert>
      </div>
    );
  const f = res.data as unknown as Kept;
  const layout = layoutRes.data as unknown as PayLayout;
  const rows = f.rows.map(payrollRow);
  const table = rows.map((r) => ({
    id: r.membershipId,
    cells: payrollCells(r, false, (b) => tp(`basis.${b}`)),
  }));
  // On the page only columns with something in them; a download has them all.
  const columns = payrollColumns(rows).filter(
    (c) => c.key === "name" || table.some((r) => r.cells[c.key]),
  );
  const missing = layout ? columnsLeftOut(layout.columns, payrollTotals(rows)) : [];
  const missingWords = missing.map((k) => t(`missing.${k}`));
  const unplaced = layout ? unplacedFigures(layout.columns, rows) : [];
  const file = (query: string) => `${self}/export?file=${f.id}${query}`;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("period", { from: formatDate(f.from), to: formatDate(f.to) })}
        back={back}
      />
      {f.state === "made" ? null : (
        <Alert tone="info" live={false}>
          {t("closed")}
          {f.replaced_by ? (
            <>
              {" "}
              <Link
                href={`${self}/file/${f.replaced_by}`}
                prefetch={false}
                className="font-semibold underline underline-offset-4"
              >
                {t("newer")}
              </Link>
            </>
          ) : null}
        </Alert>
      )}
      {f.changed.length ? (
        <Alert tone="warning" title={t("changed")} live={false}>
          {t("changedHint", { n: f.changed.length, names: f.changed.join(", ") })}
        </Alert>
      ) : null}
      <TintBox
        heading="h2"
        tone="peach"
        title={t(`states.${f.state}`)}
        count={t("people", { n: rows.length })}
        description={
          f.made_by
            ? t("madeBy", { name: f.made_by, date: formatDate(f.made_at) })
            : t("madeOn", { date: formatDate(f.made_at) })
        }
      >
        <div className="border-border border-t">
          <TableScroll>
            <Table>
              <TableHeader>
                <tr>
                  {columns.map((c) => (
                    <TableHead key={c.key}>
                      {tp(c.label as "csvName").replace(" (£)", "")}
                    </TableHead>
                  ))}
                </tr>
              </TableHeader>
              <TableBody>
                {table.map(({ id: row, cells }) => {
                  return (
                    <TableRow key={row}>
                      {columns.map((c) => {
                        const v = cells[c.key] ?? null;
                        return (
                          <TableCell key={c.key} className={c.key === "name" ? "font-medium" : ""}>
                            {v === null || v === ""
                              ? "—"
                              : c.kind === "pence"
                                ? formatPence(Number(v))
                                : v}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableScroll>
        </div>
      </TintBox>
      {f.state === "made" ? (
        <>
          <TintBox
            heading="h2"
            tone="mauve"
            title={t("download")}
            description={
              f.downloaded_at
                ? t("downloaded", { date: formatDate(f.downloaded_at) })
                : t("notDownloaded")
            }
          >
            <BoxBody>
              <div className="flex flex-wrap gap-3">
                {layout && !missing.length ? (
                  <Button asChild variant="secondary">
                    <a href={file("&columns=own")} download>
                      {t("own")}
                    </a>
                  </Button>
                ) : null}
                {(["csv", "xlsx", "pdf"] as const).map((k) => (
                  <Button asChild variant="secondary" key={k}>
                    <a href={file(`&format=${k}`)} download>
                      {t(k)}
                    </a>
                  </Button>
                ))}
              </div>
              {missing.length ? (
                <Alert tone="warning" live={false}>
                  {t("ownMissing", {
                    what:
                      missingWords.length === 2
                        ? t("and", { a: missingWords[0]!, b: missingWords[1]! })
                        : missingWords[0]!,
                  })}
                </Alert>
              ) : null}
              {unplaced.length ? (
                <Alert tone="warning" live={false}>
                  {t("unplaced", {
                    what: new Intl.ListFormat("en-GB").format(
                      unplaced.map((k) => t(`unplacedWords.${k}`)),
                    ),
                  })}
                </Alert>
              ) : null}
              <Link
                href={`${self}/columns`}
                className="text-accent-text inline-flex min-h-11 items-center self-start font-semibold hover:underline"
              >
                {t("setColumns")}
              </Link>
              <p className="text-muted-foreground text-sm">{t("xero")}</p>
            </BoxBody>
          </TintBox>
          <TintBox heading="h2" tone="cream" title={t("takeBack")} description={t("takeBackHint")}>
            <BoxBody>
              <ActionForm action={takeBackPayRun}>
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="id" value={f.id} />
                {f.downloaded_at ? (
                  <CheckboxTile
                    name="notPaid"
                    value="on"
                    label={t("notPaid")}
                    className="self-start max-md:w-full"
                  />
                ) : null}
                <SubmitButton variant="secondary" className="self-start max-md:w-full">
                  {t("takeBack")}
                </SubmitButton>
              </ActionForm>
            </BoxBody>
          </TintBox>
        </>
      ) : null}
    </div>
  );
}
