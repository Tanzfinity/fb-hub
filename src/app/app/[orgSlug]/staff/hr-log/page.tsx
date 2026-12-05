import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { WorkforceTabs } from "@/components/app-shell/section-tabs";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { TableScroll } from "@/components/ui/table-scroll";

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
      <PageHeader eyebrow={t("eyebrow")} title={t("title")} description={t("description")} />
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
  const { data } = await supabase.rpc("hr_access_log_list", {
    p_org: ws.organisation.id,
    p_limit: 200,
  });
  const rows = data ?? [];
  const label = (a: string) =>
    (ACTIONS as readonly string[]).includes(a) ? t(`actions.${a as (typeof ACTIONS)[number]}`) : a;

  return (
    <div className="flex flex-col gap-6">
      {header}
      {rows.length ? (
        <Card>
          <CardContent className="pt-6">
            <TableScroll>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-muted-foreground text-left">
                    <th className="py-1 pr-3 font-medium">{t("when")}</th>
                    <th className="py-1 pr-3 font-medium">{t("who")}</th>
                    <th className="py-1 pr-3 font-medium">{t("what")}</th>
                    <th className="py-1 font-medium">{t("whose")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} className="border-border border-t">
                      <td className="py-2 pr-3 whitespace-nowrap">
                        {formatDateTime(r.created_at)}
                      </td>
                      <td className="py-2 pr-3">{r.actor_name || "—"}</td>
                      <td className="py-2 pr-3">{label(r.action)}</td>
                      <td className="py-2">{r.member_name || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          </CardContent>
        </Card>
      ) : (
        <EmptyState title={t("empty")} />
      )}
    </div>
  );
}
