import type { Metadata } from "next";
import { siteOrigin } from "@/lib/site-origin";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import QRCode from "qrcode";
import { Printer, QrCode, Tablet } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Input, Label } from "@/components/ui/form-controls";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import { formatDateTime, formatLongDate } from "@/core/time";
import { DepartmentLimit } from "@/components/department-limit";
import { coversWholeProperty } from "@/modules/rota/scope";
import { rotateQr, saveClockSettings } from "@/modules/time/actions";
import { KioskLinkForm } from "@/modules/time/components/kiosk-link-form";
import { UseMyLocation } from "@/modules/time/components/use-my-location";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("time.setup");
  return { title: t("title") };
}

/** How staff clock in at the current property: tablet or QR code, and where the property is. */
export default async function ClockingSetupPage({
  params,
}: PageProps<"/app/[orgSlug]/rota/clocking">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "time_attendance");
  if (!can(ws, "time.manage")) notFound();
  const t = await getTranslations("time.setup");
  const tr = await getTranslations("rota");
  const { current } = await getCurrentProperty(ws);
  const slug = ws.organisation.slug;
  if (!current) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        <PageHeader kicker={formatLongDate(new Date())} title={t("title")} />
        <Alert tone="info">{tr("noProperty")}</Alert>
      </div>
    );
  }
  // Clocking is for every department: only people who run the whole property change it.
  const mayChange = coversWholeProperty(ws, current.id);
  const supabase = await createClient();
  const { data: settings } = await supabase
    .from("clock_settings")
    .select(
      "method, latitude, longitude, radius_m, qr_token, kiosk_created_at, auto_approve, auto_approve_minutes",
    )
    .eq("location_id", current.id)
    .maybeSingle();
  const method = settings?.method ?? "qr";
  const qrUrl = settings ? `${await siteOrigin()}/clock/${settings.qr_token}` : null;
  const qrSvg =
    qrUrl && method === "qr"
      ? await QRCode.toString(qrUrl, { type: "svg", margin: 1, errorCorrectionLevel: "M" })
      : null;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date())} · ${current.name}`}
        title={t("title")}
        description={t("description")}
        back={{ href: `/app/${slug}/rota/timesheets`, label: t("backToTimesheets") }}
      />
      {!mayChange ? <DepartmentLimit area="clocking" failed={false} /> : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("howTitle")}</CardTitle>
          <CardDescription>{t("howHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={saveClockSettings}>
            <fieldset
              disabled={!mayChange}
              className="grid min-w-0 grid-cols-1 gap-5 sm:grid-cols-2"
            >
              <legend className="sr-only">{t("howTitle")}</legend>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="locationId" value={current.id} />
              <fieldset className="grid min-w-0 gap-3 sm:col-span-2 sm:grid-cols-2">
                <legend className="mb-2 text-sm font-medium">{t("method")}</legend>
                {(
                  [
                    ["qr", QrCode],
                    ["kiosk", Tablet],
                  ] as const
                ).map(([m, Icon]) => (
                  <label
                    key={m}
                    className="border-input bg-surface has-checked:border-primary has-checked:bg-tint flex cursor-pointer gap-3 rounded-md border-[1.5px] p-4"
                  >
                    <input
                      type="radio"
                      name="method"
                      value={m}
                      defaultChecked={method === m}
                      className="mt-1"
                    />
                    <span className="min-w-0">
                      <span className="flex items-center gap-2 font-semibold">
                        <Icon className="size-4" aria-hidden />
                        {t(`methods.${m}`)}
                      </span>
                      <span className="text-muted-foreground block text-sm">
                        {t(`methods.${m}Hint`)}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <div className="flex flex-col gap-2">
                <Label htmlFor="clock-lat">{t("latitude")}</Label>
                <Input
                  id="clock-lat"
                  name="latitude"
                  inputMode="decimal"
                  defaultValue={settings?.latitude ?? ""}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="clock-lng">{t("longitude")}</Label>
                <Input
                  id="clock-lng"
                  name="longitude"
                  inputMode="decimal"
                  defaultValue={settings?.longitude ?? ""}
                />
              </div>
              <div className="sm:col-span-2">
                <UseMyLocation latId="clock-lat" lngId="clock-lng" />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="clock-radius">{t("radius")}</Label>
                <Input
                  id="clock-radius"
                  name="radius"
                  type="number"
                  min={25}
                  max={2000}
                  step={5}
                  defaultValue={settings?.radius_m ?? 150}
                />
              </div>
              <p className="text-muted-foreground text-sm sm:col-span-2">{t("privacy")}</p>
              <div className="sm:col-span-2">
                <CheckboxTile
                  name="autoApprove"
                  value="on"
                  label={t("autoApprove")}
                  hint={t("autoApproveHint")}
                  defaultChecked={settings?.auto_approve ?? false}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="clock-auto-minutes">{t("autoApproveMinutes")}</Label>
                <Input
                  id="clock-auto-minutes"
                  name="autoApproveMinutes"
                  type="number"
                  min={0}
                  max={30}
                  defaultValue={settings?.auto_approve_minutes ?? 5}
                />
              </div>
              {mayChange ? (
                <SubmitButton size="md" className="sm:justify-self-start">
                  {t("save")}
                </SubmitButton>
              ) : null}
            </fieldset>
          </ActionForm>
        </CardContent>
      </Card>

      {settings && method === "qr" && qrSvg ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <QrCode className="text-accent-text size-5" aria-hidden />
              {t("qrTitle")}
            </CardTitle>
            <CardDescription>{t("qrHint")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div
              className="paper w-48 shrink-0 rounded-md p-2"
              role="img"
              aria-label={t("qrAlt", { place: current.name })}
              dangerouslySetInnerHTML={{ __html: qrSvg }}
            />
            <div className="flex flex-col gap-3">
              <Button asChild variant="secondary" size="sm" className="h-11 sm:h-9">
                <Link href={`/app/${slug}/rota/clocking/poster`} target="_blank">
                  <Printer aria-hidden />
                  {t("printPoster")}
                </Link>
              </Button>
              {mayChange ? (
                <>
                  <ActionForm action={rotateQr}>
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="locationId" value={current.id} />
                    <SubmitButton size="sm" className="h-11 sm:h-9" variant="ghost">
                      {t("rotate")}
                    </SubmitButton>
                  </ActionForm>
                  <p className="text-muted-foreground text-xs">{t("rotateHint")}</p>
                </>
              ) : null}
              <p className="text-muted-foreground text-xs break-all">
                {t("qrLink")}{" "}
                <a href={qrUrl ?? ""} className="text-primary underline">
                  {qrUrl}
                </a>
              </p>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {settings && method === "kiosk" ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Tablet className="text-accent-text size-5" aria-hidden />
              {t("kioskTitle")}
            </CardTitle>
            <CardDescription>
              {settings.kiosk_created_at
                ? t("kioskMade", { when: formatDateTime(settings.kiosk_created_at) })
                : t("kioskHint")}
            </CardDescription>
          </CardHeader>
          {mayChange ? (
            <CardContent>
              <KioskLinkForm
                orgSlug={slug}
                locationId={current.id}
                hasLink={Boolean(settings.kiosk_created_at)}
              />
            </CardContent>
          ) : null}
        </Card>
      ) : null}
      {!settings && mayChange ? <Alert tone="info">{t("saveFirst")}</Alert> : null}
    </div>
  );
}
