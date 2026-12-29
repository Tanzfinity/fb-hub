import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { Kiosk } from "@/modules/time/components/kiosk";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("time.kiosk");
  return { title: t("title"), robots: { index: false, follow: false } };
}

type Info = { organisation: string; location: string };

/**
 * The tablet at a property. Opened from the secret link a manager makes in
 * Clocking set-up; no one signs in on the tablet itself.
 */
export default async function KioskPage({ params }: PageProps<"/kiosk/[token]">) {
  const { token } = await params;
  const t = await getTranslations("time.kiosk");
  const supabase = await createClient();
  const { data } = await loaded(supabase.rpc("kiosk_info", { p_token: token }));
  const info = data as Info | null;
  if (!info) {
    return (
      <main
        data-look="sunrise-colours"
        className="mx-auto flex min-h-dvh max-w-lg items-center p-6"
      >
        <h1 className="sr-only">{t("title")}</h1>
        <Alert tone="warning" title={t("invalidTitle")}>
          {t("invalid")}
        </Alert>
      </main>
    );
  }
  return <Kiosk token={token} organisation={info.organisation} location={info.location} />;
}
