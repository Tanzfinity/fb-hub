import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { ActionRow } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { can, type Workspace } from "@/core/tenancy";
import { HR_PARTNERS_PATH } from "../data";

/** The way to HR connections, for whoever may open that page; nothing for anybody else. */
export async function HrConnectionsLink({ ws }: { ws: Workspace }) {
  if (
    !ws.enabledModules.has("hr_pay") ||
    !can(ws, "integrations.manage") ||
    !(can(ws, "hr.view") || can(ws, "pay.manage"))
  )
    return null;
  const t = await getTranslations("hr.partners");
  return (
    <TintBox heading="h2" tone="cream" title={t("title")}>
      <div className="border-border border-t">
        <ActionRow title={t("link")}>
          <Button asChild variant="secondary">
            <Link href={`/app/${ws.organisation.slug}${HR_PARTNERS_PATH}`}>
              {t("openPage")}
              <span className="sr-only">, {t("title")}</span>
            </Link>
          </Button>
        </ActionRow>
      </div>
    </TintBox>
  );
}
