import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Card } from "@/components/ui/card";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { PrintButton } from "@/modules/hr/components/print-button";
import { StatementText } from "@/modules/hr/statements/components/statement-text";
import type { MyStatement } from "@/modules/hr/statements/types";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.union.my");
  return { title: t("title") };
}

/** The statement the person was last given, to read and keep. It never asks whether they belong to a union. */
export default async function MyUnionStatementPage({
  params,
}: PageProps<"/app/[orgSlug]/me/union-statement">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "hr_pay");
  const t = await getTranslations("hr.union.my");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hr_my_statement", { p_org: ws.organisation.id });
  const mine = data as unknown as MyStatement | null;
  return (
    <div className="flex w-full max-w-4xl flex-col gap-6">
      <div className="print:hidden">
        <PageHeader
          title={t("title")}
          description={
            mine
              ? t("given", { employer: mine.employer, date: formatDate(mine.given_on) })
              : undefined
          }
          back={{ href: `/app/${ws.organisation.slug}/me/letters`, label: t("back") }}
          actions={mine ? <PrintButton label={t("print")} /> : undefined}
        />
      </div>
      {error ? (
        <Alert tone="danger">{t("failed")}</Alert>
      ) : mine ? (
        <StatementText content={mine.content} />
      ) : (
        <Card>
          <EmptyState title={t("none")} body={t("noneHint")} />
        </Card>
      )}
    </div>
  );
}
