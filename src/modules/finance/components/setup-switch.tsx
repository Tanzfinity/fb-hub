import { getTranslations } from "next-intl/server";
import { can, type Workspace } from "@/core/tenancy";
import { ViewSwitch } from "./dash/view-switch";

const PAGES = ["setup", "close", "bills", "sales", "import"] as const;
const PATHS = {
  setup: "setup",
  close: "setup/daily-close",
  bills: "setup/bills",
  sales: "sales",
  import: "import",
} as const;

/** The pages behind the Set-up tab, beside the title of each. */
export async function SetupSwitch({ ws, at }: { ws: Workspace; at: (typeof PAGES)[number] }) {
  const t = await getTranslations("finance.setup.pages");
  return (
    <ViewSwitch
      label={t("label")}
      views={PAGES.filter((p) => p === "sales" || p === "import" || can(ws, "finance.manage")).map(
        (p) => ({
          href: `/app/${ws.organisation.slug}/finance/${PATHS[p]}`,
          label: t(p),
          active: p === at,
        }),
      )}
    />
  );
}
