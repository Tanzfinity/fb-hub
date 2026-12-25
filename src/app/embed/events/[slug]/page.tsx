import type { Metadata } from "next";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import { londonToday } from "@/core/time";
import { accentStyle } from "@/core/visitor/accent";
import { FrameHeight } from "@/core/visitor/frame-height";
import { ThemeScript } from "@/core/visitor/guest-shell";
import { EnquiryForm } from "@/modules/events/online/components/enquiry-form";
import { publicForm } from "@/modules/events/online/data";

export async function generateMetadata({
  params,
}: PageProps<"/embed/events/[slug]">): Promise<Metadata> {
  const [{ slug }, t] = await Promise.all([params, getTranslations("eventEnquiry")]);
  const form = await publicForm(slug);
  return {
    title: { absolute: form ? t("title", { venue: form.venue }) : t("closedTitle") },
    robots: { index: false, follow: false },
  };
}

/**
 * The enquiry form inside a business's own website. src/proxy.ts lets only the addresses that
 * property has listed show it. It keeps a plain background, so its text is readable anywhere.
 */
export default async function EmbedEventsPage({ params }: PageProps<"/embed/events/[slug]">) {
  const [{ slug }, t, h] = await Promise.all([params, getTranslations("eventEnquiry"), headers()]);
  const form = await publicForm(slug);
  return (
    <FrameHeight message="taventra-events-height">
      <ThemeScript theme={form?.theme ?? "light"} nonce={h.get("x-nonce") ?? undefined} />
      <main
        id="main"
        data-look="sunrise-colours"
        style={accentStyle(form?.accent ?? null)}
        className="p-4"
      >
        <h1 className="sr-only">{form ? t("title", { venue: form.venue }) : t("closedTitle")}</h1>
        {form ? (
          <EnquiryForm slug={slug} form={form} today={londonToday()} />
        ) : (
          <Alert live={false} title={t("closedTitle")}>
            {t("closedBody")}
          </Alert>
        )}
      </main>
    </FrameHeight>
  );
}
