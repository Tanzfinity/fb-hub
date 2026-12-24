import type { Metadata } from "next";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import { accentStyle } from "@/modules/spa/online/accent";
import { BookingFlow } from "@/modules/spa/online/components/booking-flow";
import { FrameHeight } from "@/modules/spa/online/components/frame-height";
import { ThemeScript } from "@/modules/spa/online/components/guest-shell";
import { publicMenu } from "@/modules/spa/online/data";
import { londonToday } from "@/modules/spa/online/flow";

export async function generateMetadata({
  params,
}: PageProps<"/embed/spa/[slug]">): Promise<Metadata> {
  const [{ slug }, t] = await Promise.all([params, getTranslations("spaOnline")]);
  const menu = await publicMenu(slug);
  return {
    title: { absolute: menu ? t("title", { spa: menu.spa }) : t("closedTitle") },
    robots: { index: false, follow: false },
  };
}

/**
 * The booking screen inside a business's own website. src/proxy.ts lets only the addresses that
 * spa has listed show it. It keeps a plain background, so its text is readable on any website.
 */
export default async function EmbedSpaPage({ params }: PageProps<"/embed/spa/[slug]">) {
  const [{ slug }, t, h] = await Promise.all([params, getTranslations("spaOnline"), headers()]);
  const menu = await publicMenu(slug);
  return (
    <FrameHeight>
      <ThemeScript theme={menu?.theme ?? "light"} nonce={h.get("x-nonce") ?? undefined} />
      <main
        id="main"
        data-look="sunrise-colours"
        style={accentStyle(menu?.accent ?? null)}
        className="p-4"
      >
        <h1 className="sr-only">{menu ? t("title", { spa: menu.spa }) : t("closedTitle")}</h1>
        {menu ? (
          <BookingFlow slug={slug} menu={menu} mode="embed" today={londonToday()} />
        ) : (
          <Alert live={false} title={t("closedTitle")}>
            {t("closedBody")}
          </Alert>
        )}
      </main>
    </FrameHeight>
  );
}
