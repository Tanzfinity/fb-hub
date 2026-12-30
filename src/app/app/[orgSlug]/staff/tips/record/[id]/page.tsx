import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { MfaRequired } from "@/components/mfa/mfa-required";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/feedback";
import { TableScroll } from "@/components/ui/table-scroll";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate } from "@/core/time";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { PrintButton } from "@/modules/hr/components/print-button";
import { monthName, type TipRecordLine, type TipsPage } from "@/modules/hr/tips";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.tips");
  return { title: t("recordTitle") };
}

/** A record that was given, to print for somebody who has left. Opening it never answers a request. */
export default async function TipRecordPage({
  params,
}: PageProps<"/app/[orgSlug]/staff/tips/record/[id]">) {
  const { orgSlug, id } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  requireModule(ws, "hr_pay");
  if (!can(ws, "pay.manage")) notFound();
  const t = await getTranslations("hr.tips");
  const self = `/app/${ws.organisation.slug}/staff/tips`;
  const back = { href: self, label: t("back") };
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("recordTitle")} back={back} />
        <MfaRequired next={self} />
      </div>
    );
  const supabase = await createClient();
  const { data } = await loaded(supabase.rpc("pay_tips", { p_org: ws.organisation.id }));
  const request = (data as unknown as TipsPage).requests.find((r) => r.id === id);
  if (!request?.answered_at) notFound();
  const record = await loaded(supabase.rpc("pay_answer_tip_request", { p_id: id }));
  const lines = (record.data ?? []) as unknown as TipRecordLine[];
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("recordTitle")}
        description={t("recordFor", {
          name: request.name,
          from: monthName(request.from),
          to: monthName(request.to),
        })}
        back={back}
        actions={<PrintButton label={t("print")} />}
      />
      <TintBox
        heading="h2"
        tone="peach"
        title={ws.organisation.name}
        description={t("given", { date: formatDate(request.answered_at) })}
      >
        {lines.length ? (
          <div className="border-border border-t">
            <TableScroll label={t("recordTitle")}>
              <Table>
                <TableHeader>
                  <tr>
                    <TableHead>{t("month")}</TableHead>
                    <TableHead>{t("property")}</TableHead>
                    <TableHead>{t("allTips")}</TableHead>
                    <TableHead>{t("ownTips")}</TableHead>
                  </tr>
                </TableHeader>
                <TableBody>
                  {lines.map((l) => (
                    <TableRow key={`${l.month}-${l.place}`}>
                      <TableCell>{monthName(l.month)}</TableCell>
                      <TableCell>{l.place}</TableCell>
                      <TableCell>{formatPence(l.total_pence)}</TableCell>
                      <TableCell className="font-semibold">{formatPence(l.own_pence)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableScroll>
          </div>
        ) : (
          <EmptyState title={t("noRecord")} />
        )}
      </TintBox>
    </div>
  );
}
