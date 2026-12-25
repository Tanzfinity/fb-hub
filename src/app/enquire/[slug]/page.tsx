import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import { londonToday } from "@/core/time";
import { GuestShell } from "@/core/visitor/guest-shell";
import { EnquiryForm } from "@/modules/events/online/components/enquiry-form";
import { publicForm } from "@/modules/events/online/data";

export async function generateMetadata({
  params,
}: PageProps<"/enquire/[slug]">): Promise<Metadata> {
  const [{ slug }, t] = await Promise.all([params, getTranslations("eventEnquiry")]);
  const form = await publicForm(slug);
  return {
    title: { absolute: form ? t("title", { venue: form.venue }) : t("closedTitle") },
    robots: { index: false, follow: false },
  };
}

/** A business's own events enquiry page, for a button on its website. */
export default async function EnquirePage({ params }: PageProps<"/enquire/[slug]">) {
  const [{ slug }, t] = await Promise.all([params, getTranslations("eventEnquiry")]);
  const form = await publicForm(slug);
  if (!form) {
    return (
      <GuestShell title={t("closedTitle")} theme="light" accent={null}>
        <Alert live={false}>{t("closedBody")}</Alert>
      </GuestShell>
    );
  }
  return (
    <GuestShell title={t("title", { venue: form.venue })} theme={form.theme} accent={form.accent}>
      <EnquiryForm slug={slug} form={form} today={londonToday()} />
    </GuestShell>
  );
}
