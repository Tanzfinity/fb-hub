import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { Alert, Badge } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { formatDate, londonToday, addDays } from "@/core/time";
import type { Workspace } from "@/core/tenancy";
import {
  addRotaEvent,
  addTimeBand,
  deleteRotaEvent,
  deleteTimeBand,
  saveCoversPerHour,
  saveOpeningHours,
} from "../calendar-actions";
import { coversWholeProperty } from "../scope";

/**
 * Planning calendar settings for a property: opening hours, time bands,
 * events and blackout dates, and the covers-per-hour ratio for the forecast.
 * They are for every department, so someone who plans only some reads them.
 */
export async function CalendarSettings({
  ws,
  locationId,
  orgWide,
  coversPerHour,
  part,
  addHref,
  closeHref,
}: {
  ws: Workspace;
  locationId: string;
  orgWide: boolean;
  coversPerHour: number | null;
  /** Which part of the planning page is open. */
  part: "opening" | "events" | "ratio";
  /** Opens the form for a new event; unset while it is open. */
  addHref?: string;
  /** Closes it again; the form shows only when this is set. */
  closeHref?: string;
}) {
  const t = await getTranslations("rota.calendar");
  const tc = await getTranslations("common");
  const tw = await getTranslations("rota.weekdays");
  const td = await getTranslations("rota.departmentLimits");
  const mayChange = coversWholeProperty(ws, locationId);
  const supabase = await createClient();
  const org = ws.organisation.id;
  const slug = ws.organisation.slug;
  const from = addDays(londonToday(), -7);
  const [hours, bands, events] = await Promise.all([
    loaded(
      supabase
        .from("rota_opening_hours")
        .select("weekday, closed, opens_at, closes_at")
        .eq("organisation_id", org)
        .eq("location_id", locationId),
    ),
    loaded(
      supabase
        .from("rota_time_bands")
        .select("id, name, starts_at, ends_at")
        .eq("organisation_id", org)
        .eq("location_id", locationId)
        .order("starts_at"),
    ),
    loaded(
      supabase
        .from("rota_events")
        .select("id, kind, name, starts_on, ends_on, note")
        .eq("organisation_id", org)
        .eq("location_id", locationId)
        .gte("ends_on", from)
        .order("starts_on")
        .limit(100),
    ),
  ]);
  const byDay = new Map((hours.data ?? []).map((h) => [h.weekday, h]));
  const hhmm = (v: string | null | undefined) => (v ? v.slice(0, 5) : "");

  return (
    <>
      {!mayChange && part !== "ratio" ? <Alert tone="info">{td("settings")}</Alert> : null}
      {part === "opening" ? (
        <Card id="opening-hours">
          <CardHeader>
            <CardTitle>{t("hoursTitle")}</CardTitle>
            <CardDescription>{t("hoursHint")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <ActionForm action={saveOpeningHours}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="locationId" value={locationId} />
              <fieldset disabled={!mayChange} className="flex min-w-0 flex-col gap-2">
                <legend className="sr-only">{t("hoursTitle")}</legend>
                {[1, 2, 3, 4, 5, 6, 7].map((d) => {
                  const h = byDay.get(d);
                  return (
                    <div
                      key={d}
                      className="grid grid-cols-2 items-center gap-2 max-sm:pb-2 sm:grid-cols-[6rem_1fr_1fr_auto]"
                    >
                      <span className="text-sm font-semibold">{tw(String(d))}</span>
                      <Input
                        type="time"
                        className="min-w-0"
                        name={`opens_${d}`}
                        aria-label={t("opens", { day: tw(String(d)) })}
                        defaultValue={hhmm(h?.opens_at)}
                      />
                      <Input
                        type="time"
                        className="min-w-0"
                        name={`closes_${d}`}
                        aria-label={t("closes", { day: tw(String(d)) })}
                        defaultValue={hhmm(h?.closes_at)}
                      />
                      <label className="flex min-h-11 items-center gap-2 max-sm:col-start-2 max-sm:row-start-1 max-sm:justify-self-end">
                        <input
                          type="checkbox"
                          name={`closed_${d}`}
                          defaultChecked={h?.closed ?? false}
                          className="accent-primary size-5"
                        />
                        {t("closed")}
                      </label>
                    </div>
                  );
                })}
              </fieldset>
              {mayChange ? (
                <SubmitButton className="self-start">{t("saveHours")}</SubmitButton>
              ) : null}
            </ActionForm>

            <div className="flex flex-col gap-3">
              <h3 className="font-semibold">{t("bandsTitle")}</h3>
              <p className="text-muted-foreground text-sm">{t("bandsHint")}</p>
              {(bands.data ?? []).length ? (
                <ul className="divide-border flex flex-col divide-y">
                  {(bands.data ?? []).map((b) => (
                    <li key={b.id} className="flex min-h-11 flex-wrap items-center gap-x-3 py-1">
                      <span className="w-40 font-semibold">{b.name}</span>
                      <span className="flex-1 tabular-nums">
                        {hhmm(b.starts_at)}–{hhmm(b.ends_at)}
                      </span>
                      {mayChange ? (
                        <ActionForm action={deleteTimeBand} hideSuccess className="gap-0">
                          <input type="hidden" name="orgSlug" value={slug} />
                          <input type="hidden" name="bandId" value={b.id} />
                          <SubmitButton
                            size="md"
                            variant="ghost"
                            aria-label={t("deleteBand", { name: b.name })}
                          >
                            {t("remove")}
                          </SubmitButton>
                        </ActionForm>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              {mayChange ? (
                <ActionForm action={addTimeBand} className="flex-row flex-wrap items-end gap-3">
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="locationId" value={locationId} />
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="band-name">{t("bandName")}</Label>
                    <Input id="band-name" name="name" required maxLength={40} className="w-40" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="band-start">{t("from")}</Label>
                    <Input id="band-start" name="startsAt" type="time" required />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="band-end">{t("to")}</Label>
                    <Input id="band-end" name="endsAt" type="time" required />
                  </div>
                  <SubmitButton variant="secondary">{t("addBand")}</SubmitButton>
                </ActionForm>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {part === "events" ? (
        <Card id="events">
          <CardHeader
            action={
              mayChange && addHref ? (
                <Button asChild variant="secondary" size="md">
                  <Link href={addHref}>{t("addEventTitle")}</Link>
                </Button>
              ) : undefined
            }
          >
            <CardTitle>{t("eventsTitle")}</CardTitle>
            <CardDescription>{t("eventsHint")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            {mayChange && closeHref ? (
              <ActionForm action={addRotaEvent} className="grid gap-3 sm:grid-cols-2">
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="locationId" value={locationId} />
                <div className="flex flex-col gap-1">
                  <Label htmlFor="event-kind">{t("kind")}</Label>
                  <Select id="event-kind" name="kind" defaultValue="event">
                    <option value="event">{t("event")}</option>
                    <option value="blackout">{t("blackout")}</option>
                  </Select>
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="event-name">{t("eventName")}</Label>
                  <Input id="event-name" name="name" required maxLength={80} />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="event-from">{t("startsOn")}</Label>
                  <Input id="event-from" name="startsOn" type="date" required />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="event-to">{t("endsOn")}</Label>
                  <Input id="event-to" name="endsOn" type="date" />
                </div>
                <div className="flex flex-col gap-1 sm:col-span-2">
                  <Label htmlFor="event-note">{t("note")}</Label>
                  <Textarea id="event-note" name="note" maxLength={300} rows={2} />
                </div>
                <div className="flex flex-wrap gap-2 sm:col-span-2">
                  <SubmitButton>{t("addEvent")}</SubmitButton>
                  <Button asChild variant="secondary">
                    <Link href={closeHref}>{tc("cancel")}</Link>
                  </Button>
                </div>
              </ActionForm>
            ) : null}
            {(events.data ?? []).length ? (
              <ul className="divide-border flex flex-col divide-y">
                {(events.data ?? []).map((e) => (
                  <li key={e.id} className="flex items-start gap-3 py-2">
                    <Badge tone={e.kind === "blackout" ? "danger" : "info"}>
                      {e.kind === "blackout" ? t("blackout") : t("event")}
                    </Badge>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{e.name}</p>
                      <p className="text-muted-foreground text-sm">
                        {e.starts_on === e.ends_on
                          ? formatDate(e.starts_on)
                          : `${formatDate(e.starts_on)} – ${formatDate(e.ends_on)}`}
                        {e.note ? ` · ${e.note}` : ""}
                      </p>
                    </div>
                    {mayChange ? (
                      <ActionForm action={deleteRotaEvent} hideSuccess className="gap-0">
                        <input type="hidden" name="orgSlug" value={slug} />
                        <input type="hidden" name="eventId" value={e.id} />
                        <SubmitButton
                          size="md"
                          variant="ghost"
                          aria-label={t("deleteEvent", { name: e.name })}
                        >
                          {t("remove")}
                        </SubmitButton>
                      </ActionForm>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground text-sm">{t("noEvents")}</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {part === "ratio" ? (
        <Card id="forecast-ratio">
          <CardHeader>
            <CardTitle>{t("ratioTitle")}</CardTitle>
            <CardDescription>{orgWide ? t("ratioHint") : t("ratioOrgWide")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={saveCoversPerHour} className="flex-row flex-wrap items-end gap-3">
              <input type="hidden" name="orgSlug" value={slug} />
              <div className="flex flex-col gap-1">
                <Label htmlFor="covers-per-hour">{t("ratioLabel")}</Label>
                <Input
                  id="covers-per-hour"
                  name="coversPerHour"
                  type="number"
                  min="0.1"
                  step="0.1"
                  defaultValue={coversPerHour ?? ""}
                  disabled={!orgWide}
                  className="w-32"
                />
              </div>
              {orgWide ? <SubmitButton>{t("saveRatio")}</SubmitButton> : null}
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
