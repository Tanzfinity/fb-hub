import type { Metadata } from "next";
import { siteOrigin } from "@/lib/site-origin";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import QRCode from "qrcode";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import { BackLink } from "@/components/app-shell/page-header";
import { PrintButton } from "@/modules/time/components/print-button";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("time.poster");
  return { title: t("title") };
}

/** A printable A4 poster with the property's clock-in QR code. */
export default async function PosterPage({
  params,
}: PageProps<"/app/[orgSlug]/rota/clocking/poster">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "time_attendance");
  if (!can(ws, "time.manage")) notFound();
  const t = await getTranslations("time.poster");
  const { current } = await getCurrentProperty(ws);
  if (!current) notFound();
  const supabase = await createClient();
  const { data } = await loaded(
    supabase
      .from("clock_settings")
      .select("qr_token, method")
      .eq("location_id", current.id)
      .maybeSingle(),
  );
  if (!data || data.method !== "qr") notFound();
  const svg = await QRCode.toString(`${await siteOrigin()}/clock/${data.qr_token}`, {
    type: "svg",
    margin: 1,
    errorCorrectionLevel: "M",
  });
  const ts = await getTranslations("time.setup");
  return (
    <div className="paper mx-auto flex max-w-xl flex-col items-center gap-6 p-4 text-center sm:p-8">
      <BackLink
        href={`/app/${ws.organisation.slug}/rota/clocking`}
        label={ts("title")}
        className="-mt-3 mb-0"
      />
      <p className="text-sm font-semibold">{ws.organisation.name}</p>
      <h1 className="text-3xl font-bold sm:text-4xl">{t("heading")}</h1>
      <p className="text-xl">{current.name}</p>
      <div
        className="w-full max-w-80 [&_svg]:h-auto [&_svg]:w-full"
        role="img"
        aria-label={t("alt")}
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      <ol className="list-decimal space-y-1 pl-6 text-left text-lg">
        <li>{t("step1")}</li>
        <li>{t("step2")}</li>
        <li>{t("step3")}</li>
      </ol>
      <p className="text-sm">{t("privacy")}</p>
      <PrintButton label={t("print")} />
    </div>
  );
}
