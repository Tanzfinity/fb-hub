import { getTranslations } from "next-intl/server";
import { LinkTabs } from "@/components/ui/link-tabs";

export const SETUP_TABS = ["general", "rooms", "hours", "booking", "consultations"] as const;
export type SetupTab = (typeof SETUP_TABS)[number];

/** The parts of the spa set-up. Online booking is a page of its own and keeps its address. */
export async function SpaSetupTabs({
  orgSlug,
  open,
}: {
  orgSlug: string;
  open: SetupTab | "online";
}) {
  const t = await getTranslations("spa.setup");
  const base = `/app/${orgSlug}/spa/setup`;
  return (
    <LinkTabs
      label={t("tabsLabel")}
      tabs={[
        ...SETUP_TABS.map((tab) => ({
          href: tab === "general" ? base : `${base}?tab=${tab}`,
          label: t(`tabs.${tab}`),
          active: tab === open,
        })),
        { href: `${base}/online`, label: t("tabs.online"), active: open === "online" },
      ]}
    />
  );
}
