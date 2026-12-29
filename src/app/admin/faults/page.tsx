import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AdminPageHeader } from "@/app/admin/admin-page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { formatDateTime } from "@/core/time";
import { loaded } from "@/lib/supabase/loaded";
import { requireAdmin } from "../guard";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("platformAdmin.faults");
  return { title: t("title"), robots: { index: false, follow: false } };
}

/** What broke on the server in the last 30 days (src/instrumentation.ts, src/lib/log/faults.ts). */
export default async function AdminFaultsPage() {
  const supabase = await requireAdmin("/admin/faults");
  const t = await getTranslations("platformAdmin.faults");
  const { data: faults } = await loaded(supabase.rpc("admin_faults"));
  return (
    <>
      <AdminPageHeader title={t("title")} description={t("description")} />
      <Card>
        <CardHeader>
          <CardTitle>{t("listTitle")}</CardTitle>
          <CardDescription>{t("listDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          {!faults?.length ? (
            <p className="text-muted-foreground text-sm">{t("none")}</p>
          ) : (
            <ul className="divide-border flex flex-col divide-y">
              {faults.map((f) => (
                <li key={`${f.kind} ${f.route} ${f.digest}`} className="flex flex-col gap-1 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="neutral">{t(`kinds.${f.kind}`)}</Badge>
                    <span className="min-w-0 font-semibold break-all">{f.route}</span>
                    <span className="text-muted-foreground ml-auto text-sm">
                      {t("seen", { count: Number(f.seen) })}
                    </span>
                  </div>
                  <p className="text-muted-foreground text-sm break-words">
                    {t("detail", {
                      digest: f.digest,
                      release: f.release,
                      first: formatDateTime(f.first_at),
                      last: formatDateTime(f.last_at),
                    })}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
