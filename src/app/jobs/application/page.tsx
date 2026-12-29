import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { GuestShell } from "@/core/visitor/guest-shell";
import { ApplicationStatus } from "@/modules/hr/hiring/components/application-status";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("jobPage.own");
  return {
    title: { absolute: t("title") },
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

/** The applicant's own application. The secret is after the # in the address, so this page never receives it. */
export default async function ApplicationPage() {
  const t = await getTranslations("jobPage.own");
  return (
    <GuestShell title={t("title")} theme="light" accent={null}>
      <ApplicationStatus />
    </GuestShell>
  );
}
