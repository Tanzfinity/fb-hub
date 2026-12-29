import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ShowMoreRows } from "@/components/ui/show-more";
import { PageHeader } from "@/components/app-shell/page-header";
import { WorkforceTabs } from "@/components/app-shell/section-tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { TableScroll } from "@/components/ui/table-scroll";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/data-table";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.log");
  return { title: t("title") };
}

const ACTIONS = [
  "view_details",
  "reveal_ni",
  "update_details",
  "view_pay",
  "set_pay",
  "export_payroll",
  "view_pay_list",
  "view_documents",
  "add_document",
  "open_document",
  "remove_document",
  "purge_document",
  "view_accidents",
  "view_accident",
  "change_accident",
  "view_document_list",
  "save_letter",
  "send_letter",
  "view_letter",
  "view_letter_list",
  "take_back_letter",
  "delete_draft_letter",
  "purge_letter",
  "save_union_details",
  "give_union_statement",
  "view_union_list",
  "save_setup",
  "hold_records",
  "release_hold",
  "view_growing",
  "save_growing",
  "take_back_growing",
  "purge_growing",
  "view_successors",
  "save_successors",
  "partner_fields",
  "partner_send",
  "partner_file",
  "partner_file_in",
  "partner_accept",
  "partner_disconnect",
  "view_partner_inbox",
  "save_vacancy",
  "decide_vacancy",
  "open_applicant",
  "open_applicant_file",
  "change_applicant",
  "delete_applicant",
  "purge_applicants",
  "starter_paper",
] as const;

/** Who looked at or changed personal details and pay, and when (audit.view, after two-step sign-in). */
export default async function HrLogPage({ params }: PageProps<"/app/[orgSlug]/staff/hr-log">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  requireModule(ws, "hr_pay");
  if (!can(ws, "audit.view")) notFound();
  const t = await getTranslations("hr.log");
  const header = (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <WorkforceTabs ws={ws} />
    </>
  );
  if (ws.user.aal !== "aal2") {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <MfaRequired next={`/app/${ws.organisation.slug}/staff/hr-log`} />
      </div>
    );
  }
  const supabase = await createClient();
  const { data } = await loaded(
    supabase.rpc("hr_access_log_list", {
      p_org: ws.organisation.id,
      p_limit: 200,
    }),
  );
  const rows = data ?? [];
  const label = (a: string) =>
    (ACTIONS as readonly string[]).includes(a) ? t(`actions.${a as (typeof ACTIONS)[number]}`) : a;

  return (
    <div className="flex flex-col gap-6">
      {header}
      {rows.length ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("title")}</CardTitle>
          </CardHeader>
          <CardContent>
            <TableScroll>
              <Table>
                <TableHeader>
                  <tr>
                    <TableHead>{t("when")}</TableHead>
                    <TableHead>{t("who")}</TableHead>
                    <TableHead>{t("what")}</TableHead>
                    <TableHead>{t("whose")}</TableHead>
                  </tr>
                </TableHeader>
                <ShowMoreRows as="tbody" columns={4}>
                  {rows.map((r, i) => (
                    <TableRow key={i}>
                      <TableCell className="whitespace-nowrap">
                        {formatDateTime(r.created_at)}
                      </TableCell>
                      <TableCell>{r.actor_name || "—"}</TableCell>
                      <TableCell>{label(r.action)}</TableCell>
                      <TableCell>{r.member_name || "—"}</TableCell>
                    </TableRow>
                  ))}
                </ShowMoreRows>
              </Table>
            </TableScroll>
          </CardContent>
        </Card>
      ) : (
        <EmptyState title={t("empty")} />
      )}
    </div>
  );
}
