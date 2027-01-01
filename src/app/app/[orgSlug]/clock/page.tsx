import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChangeHere } from "@/components/site/change-here";
import { Alert } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { coversWholeProperty } from "@/modules/rota/scope";
import { getCurrentProperty } from "@/core/properties";
import { formatDate, isoToLondonLocal, londonToday } from "@/core/time";
import { ClockPanel } from "@/modules/time/components/clock-panel";
import { ClockPinCard } from "@/modules/time/components/clock-pin-card";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("time.clock");
  return { title: t("title") };
}

type Status = {
  state: "in" | "break" | "out";
  clock_in_at?: string;
  /** They clocked in and never clocked out, more than 24 hours ago. */
  missed?: string;
  location_id?: string;
  method: "kiosk" | "qr" | null;
  configured: boolean;
  has_location: boolean;
  has_pin: boolean;
};

/** Clock in and out. QR properties: after scanning the code. Tablet properties: shows the PIN. */
export default async function ClockPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/clock">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "time_attendance");
  const t = await getTranslations("time.clock");
  const { current, properties } = await getCurrentProperty(ws);
  const wanted = typeof sp.location === "string" ? sp.location : null;
  const place = properties.find((p) => p.id === wanted) ?? current;
  const code = typeof sp.code === "string" && /^[0-9a-f]{32}$/.test(sp.code) ? sp.code : null;
  const slug = ws.organisation.slug;

  if (!place || !can(ws, "time.clock")) {
    return (
      <div className="flex w-full max-w-xl flex-col gap-6">
        <PageHeader title={t("title")} />
        <Alert tone="info">{t("notForYou")}</Alert>
      </div>
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("clock_status", {
    p_org: ws.organisation.id,
    p_location: place.id,
  });
  const status = data as Status | null;
  const elsewhere = status?.location_id && status.location_id !== place.id;
  // Show the date too when the clock-in wasn't today (a forgotten clock-out).
  const sinceLocal = status?.clock_in_at ? isoToLondonLocal(status.clock_in_at) : null;
  const since = sinceLocal
    ? sinceLocal.slice(0, 10) === londonToday()
      ? sinceLocal.slice(11, 16)
      : `${formatDate(sinceLocal.slice(0, 10))} ${sinceLocal.slice(11, 16)}`
    : null;

  return (
    <div className="flex w-full max-w-xl flex-col gap-6">
      <PageHeader title={t("title")} />

      {!error && status?.missed ? (
        <Alert tone="warning">{t("missed", { date: formatDate(status.missed) })}</Alert>
      ) : null}
      {error ? (
        <Alert tone="danger">{t("loadFailed")}</Alert>
      ) : !status?.configured ? (
        can(ws, "time.manage") && coversWholeProperty(ws, place.id) ? (
          <ChangeHere link={t("openSettings")} href={`/app/${slug}/rota/clocking`}>
            {t("notSetUpYou")}
          </ChangeHere>
        ) : (
          <Alert tone="info">{t("notSetUp")}</Alert>
        )
      ) : status.method === "kiosk" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("kioskTitle")}</CardTitle>
            <CardDescription>
              {status.state === "out"
                ? t("kioskBody", { place: place.name })
                : t("kioskBodyIn", { since: since ?? "" })}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ClockPinCard orgSlug={slug} />
          </CardContent>
        </Card>
      ) : elsewhere ? (
        <Alert tone="warning">{t("elsewhere")}</Alert>
      ) : code ? (
        <Card>
          <CardContent className="pt-6">
            <ClockPanel
              orgSlug={slug}
              locationId={place.id}
              code={code}
              state={status.state}
              since={since}
            />
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{status.state === "out" ? t("scanToIn") : t("scanToOut")}</CardTitle>
            <CardDescription>{t("scanBody", { place: place.name })}</CardDescription>
          </CardHeader>
          {status.state !== "out" ? (
            <CardContent>
              <p className="text-lg font-semibold">
                {status.state === "break" ? t("stateBreak") : t("stateIn", { since: since ?? "" })}
              </p>
            </CardContent>
          ) : null}
        </Card>
      )}

      <Link
        href={`/app/${slug}/rota/me`}
        className="text-accent-text inline-flex min-h-11 items-center self-start font-semibold hover:underline"
      >
        {t("myTime")}
      </Link>
    </div>
  );
}
