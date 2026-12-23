import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import { BookingFlow } from "@/modules/spa/online/components/booking-flow";
import { GuestShell } from "@/modules/spa/online/components/guest-shell";
import { publicMenu } from "@/modules/spa/online/data";
import { londonToday } from "@/modules/spa/online/flow";

export async function generateMetadata({ params }: PageProps<"/book/[slug]">): Promise<Metadata> {
  const [{ slug }, t] = await Promise.all([params, getTranslations("spaOnline")]);
  const menu = await publicMenu(slug);
  return {
    title: { absolute: menu ? t("title", { spa: menu.spa }) : t("closedTitle") },
    robots: { index: false, follow: false },
  };
}

/** A spa's own booking page, for a "Book now" button on the business's website. */
export default async function BookPage({ params }: PageProps<"/book/[slug]">) {
  const [{ slug }, t] = await Promise.all([params, getTranslations("spaOnline")]);
  const menu = await publicMenu(slug);
  if (!menu) {
    return (
      <GuestShell title={t("closedTitle")} theme="light" accent={null}>
        <Alert live={false}>{t("closedBody")}</Alert>
      </GuestShell>
    );
  }
  return (
    <GuestShell title={t("title", { spa: menu.spa })} theme={menu.theme} accent={menu.accent}>
      <BookingFlow slug={slug} menu={menu} mode="page" today={londonToday()} />
    </GuestShell>
  );
}
