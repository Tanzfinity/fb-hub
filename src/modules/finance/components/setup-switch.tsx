import { getTranslations } from "next-intl/server";
import { can, type Workspace } from "@/core/tenancy";
import { ViewSwitch } from "./dash/view-switch";

const PAGES = ["setup", "close", "sales", "import"] as const;

/** The pages behind the Set-up tab, beside the title of each. */
export async function SetupSwitch({ ws, at }: { ws: Workspace; at: (typeof PAGES)[number] }) {
  const t = await getTranslations("finance.setup.pages");
  return (
    <ViewSwitch
      label={t("label")}
      views={PAGES.filter((p) => (p !== "setup" && p !== "close") || can(ws, "finance.manage")).map(
        (p) => ({
          href: `/app/${ws.organisation.slug}/finance/${p === "close" ? "setup/daily-close" : p}`,
          label: t(p),
          active: p === at,
        }),
      )}
    />
  );
}
