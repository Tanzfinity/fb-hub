import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Alert } from "@/components/ui/feedback";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { createClient } from "@/lib/supabase/server";
import { ColumnsForm } from "@/modules/hr/components/columns-form";
import type { PayLayout } from "@/modules/hr/pay-run";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.payRun");
  return { title: t("columnsTitle") };
}

/** The headings and the order that the business's payroll product asks for. */
export default async function PayColumnsPage({
  params,
}: PageProps<"/app/[orgSlug]/staff/pay/columns">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  requireModule(ws, "hr_pay");
  if (!can(ws, "pay.manage")) notFound();
  const t = await getTranslations("hr.payRun");
  const self = `/app/${ws.organisation.slug}/staff/pay`;
  const header = (
    <PageHeader
      title={t("columnsTitle")}
      description={t("columnsDescription")}
      back={{ href: `${self}?view=payroll`, label: t("back") }}
    />
  );
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        {header}
        <MfaRequired next={`${self}/columns`} />
      </div>
    );
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("pay_file_layout", { p_org: ws.organisation.id });
  const layout = data as unknown as PayLayout;
  return (
    <div className="flex flex-col gap-6">
      {header}
      {error ? (
        <Alert tone="danger">{t("failed")}</Alert>
      ) : (
        <ColumnsForm
          key={layout?.updated_at ?? "new"}
          orgSlug={ws.organisation.slug}
          layout={layout}
          canEdit={can(ws, "locations.access_all")}
        />
      )}
    </div>
  );
}
