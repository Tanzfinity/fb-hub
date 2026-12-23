import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { GuestShell } from "@/modules/spa/online/components/guest-shell";
import { ManageBooking } from "@/modules/spa/online/components/manage-booking";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("spaOnline");
  return {
    title: { absolute: t("manage.title") },
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

/** The guest's own booking. The secret is after the # in the address, so this page never receives it. */
export default async function ManagePage() {
  const t = await getTranslations("spaOnline");
  return (
    <GuestShell title={t("manage.title")} theme="light" accent={null}>
      <ManageBooking />
    </GuestShell>
  );
}
