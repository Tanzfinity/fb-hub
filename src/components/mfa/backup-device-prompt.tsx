import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { getSessionClaims } from "@/core/auth";
import type { Workspace } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";

/**
 * On an owner's Home while their codes come from a single device: losing it locks them out of
 * everything. Only sessions that entered a code are asked about, so nobody else costs a query.
 */
export async function BackupDevicePrompt({ ws }: { ws: Workspace }) {
  if (ws.organisation.is_demo || (await getSessionClaims())?.aal !== "aal2") return null;
  const supabase = await createClient();
  // A failed read shows nothing: Security, one tap away, has the same warning.
  const { data } = await supabase.rpc("backup_device_missing", { p_org: ws.organisation.id });
  if (!data) return null;
  const t = await getTranslations("mfa.backup");
  const back = encodeURIComponent(`/app/${ws.organisation.slug}`);
  return (
    <Alert tone="warning" title={t("title")} live={false}>
      {t("body")}{" "}
      <Link
        href={`/account/security?next=${back}`}
        className="font-semibold underline underline-offset-2"
      >
        {t("add")}
      </Link>
    </Alert>
  );
}
