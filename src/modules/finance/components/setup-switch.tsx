import { getTranslations } from "next-intl/server";
import { can, type Workspace } from "@/core/tenancy";
import { loadLinks } from "../link-load";
import { nothingYet } from "../links";
import { ViewSwitch } from "./dash/view-switch";

const PAGES = ["setup", "close", "bills", "sales", "import", "accounts"] as const;
const PATHS = {
  setup: "setup",
  close: "setup/daily-close",
  bills: "setup/bills",
  sales: "sales",
  import: "import",
  accounts: "setup/accounts",
} as const;

/** The pages behind the Set-up tab, beside the title of each. */
export async function SetupSwitch({ ws, at }: { ws: Workspace; at: (typeof PAGES)[number] }) {
  const [t, links] = await Promise.all([
    getTranslations("finance.setup.pages"),
    // a way to somewhere else: if it can't be read, the page that is open still shows
    loadLinks(ws).catch(() => null),
  ]);
  // The accounting software is left out while nobody can connect it.
  const shown = PAGES.filter(
    (p) => p !== "accounts" || at === "accounts" || (links !== null && !nothingYet(links)),
  );
  return (
    <ViewSwitch
      label={t("label")}
      views={shown
        .filter((p) => p === "sales" || p === "import" || can(ws, "finance.manage"))
        .map((p) => ({
          href: `/app/${ws.organisation.slug}/finance/${PATHS[p]}`,
          label: t(p),
          active: p === at,
        }))}
    />
  );
}
