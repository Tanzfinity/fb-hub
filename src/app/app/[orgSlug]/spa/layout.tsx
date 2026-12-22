import { getTranslations } from "next-intl/server";
import { Lock } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import { spaAccess } from "@/modules/spa/department-link";

/**
 * Says plainly when a spa is closed to the person, instead of an empty diary. The database is the
 * boundary (private.rls_spa_locations); this only reads its answer. Someone who can open another
 * property's spa still gets the page, so links to its bookings work.
 */
export default async function SpaLayout({ children, params }: LayoutProps<"/app/[orgSlug]/spa">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  if (!ws.enabledModules.has("spa")) return children;
  const supabase = await createClient();
  const [{ current }, open] = await Promise.all([
    getCurrentProperty(ws),
    supabase.rpc("spa_my_locations", { p_org: ws.organisation.id }),
  ]);
  const access = spaAccess(open.error ? null : (open.data ?? []), current?.id ?? null);
  if (access === "open") return children;
  const t = await getTranslations("spa.departmentLink");
  if (access === "closed") {
    const ts = await getTranslations("spa.dashboard");
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={ts("title")} />
        <EmptyState icon={Lock} title={t("closedTitle")} body={t("closedBody")} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <Alert tone="warning">
        {access === "unknown"
          ? t("checkFailed")
          : t("closedHere", { property: current?.name ?? "" })}
      </Alert>
      {children}
    </div>
  );
}
