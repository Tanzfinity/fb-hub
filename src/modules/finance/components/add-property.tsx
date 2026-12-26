import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { can, type Workspace } from "@/core/tenancy";

/** The business has no property yet: what Finance waits for, and where to add one. */
export async function AddProperty({ ws }: { ws: Workspace }) {
  const t = await getTranslations("finance.setup.noProperty");
  const may = can(ws, "locations.manage");
  return (
    <EmptyState
      title={t("title")}
      body={t(may ? "body" : "ask")}
      action={
        may ? (
          <Button asChild>
            <Link href={`/app/${ws.organisation.slug}/settings/locations`}>{t("action")}</Link>
          </Button>
        ) : undefined
      }
    />
  );
}
