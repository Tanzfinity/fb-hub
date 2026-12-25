import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { GuestShell } from "@/core/visitor/guest-shell";
import { OrganiserPage } from "@/modules/events/documents/components/organiser-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("eventDocument");
  return {
    title: { absolute: t("title") },
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

/** A proposal or contract, for the organiser. The code is after the #, so this page never receives it. */
export default async function EventDocumentPage() {
  const t = await getTranslations("eventDocument");
  return (
    <GuestShell title={t("title")} theme="light" accent={null}>
      <OrganiserPage />
    </GuestShell>
  );
}
