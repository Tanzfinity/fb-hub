import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { addDays, formatDate, isoToLondonLocal, londonToday } from "@/core/time";
import {
  addAvailability,
  cancelLeave,
  removeAvailability,
  requestLeave,
} from "@/modules/rota/actions";
import { weekBounds } from "@/modules/rota/week";
import { workedHours } from "@/modules/rota/working-time";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("rota");
  return { title: t("myShifts") };
}

const hhmm = (iso: string) => isoToLondonLocal(iso).slice(11, 16);
const STATUS_TONE = {
  pending: "warning",
  approved: "success",
  declined: "danger",
  cancelled: "neutral",
} as const;

/** The person's own published shifts, leave requests, availability and claims. */
export default async function MyShiftsPage({ params }: PageProps<"/app/[orgSlug]/rota/me">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "rota");
  const t = await getTranslations("rota");
  const tw = await getTranslations("rota.weekdays");
  const supabase = await createClient();
  const org = ws.organisation.id;
  const today = londonToday();
  const from = weekBounds(today).startIso;
  const slug = ws.organisation.slug;

  const [shifts, leave, availability, claims, locations] = await Promise.all([
    supabase
      .from("shifts")
      .select("id, location_id, starts_at, ends_at, break_minutes, role_label, notes")
      .eq("organisation_id", org)
      .eq("membership_id", ws.membershipId)
      .eq("status", "published")
      .gte("ends_at", from)
      .order("starts_at")
      .limit(60),
    supabase
      .from("leave_requests")
      .select("id, kind, starts_on, ends_on, status, note, decision_note")
      .eq("organisation_id", org)
      .eq("membership_id", ws.membershipId)
      .gte("ends_on", addDays(today, -60))
      .order("starts_on", { ascending: false }),
    supabase
      .from("availability")
      .select("id, weekday, start_time, end_time, note")
      .eq("organisation_id", org)
      .eq("membership_id", ws.membershipId)
      .order("weekday"),
    supabase
      .from("shift_claims")
      .select("id, status, shift_id, created_at")
      .eq("organisation_id", org)
      .eq("membership_id", ws.membershipId)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase.from("locations").select("id, name").eq("organisation_id", org),
  ]);
  const place = new Map((locations.data ?? []).map((l) => [l.id, l.name]));
  const upcoming = (shifts.data ?? []).filter((s) => s.ends_at >= new Date().toISOString());
  const dow = (d: string) => ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        eyebrow={ws.organisation.name}
        title={t("myShifts")}
        back={{ href: `/app/${slug}/rota`, label: t("backToRota") }}
      />

      <Card>
        <CardHeader>
          <CardTitle>{t("me.upcoming")}</CardTitle>
        </CardHeader>
        <CardContent>
          {upcoming.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t("me.noShifts")}</p>
          ) : (
            <ul className="divide-border flex flex-col divide-y">
              {upcoming.map((s) => {
                const day = isoToLondonLocal(s.starts_at).slice(0, 10);
                const hours = workedHours({
                  startsAt: s.starts_at,
                  endsAt: s.ends_at,
                  breakMinutes: s.break_minutes,
                });
                return (
                  <li key={s.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-3">
                    <span className="w-32 font-semibold">
                      {tw(String(dow(day)))} {formatDate(day).slice(0, 5)}
                    </span>
                    <span className="font-semibold tabular-nums">
                      {hhmm(s.starts_at)}–{hhmm(s.ends_at)}
                    </span>
                    <span className="text-muted-foreground text-sm">
                      {[
                        place.get(s.location_id),
                        s.role_label,
                        t("me.shiftHours", { n: Math.round(hours * 10) / 10, b: s.break_minutes }),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {s.notes ? <span className="w-full text-sm">{s.notes}</span> : null}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {(claims.data ?? []).length ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("me.claims")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {(claims.data ?? []).map((c) => (
              <p key={c.id} className="flex items-center justify-between gap-2 text-sm">
                <span>{t("me.claimMade", { date: formatDate(c.created_at.slice(0, 10)) })}</span>
                <Badge tone={STATUS_TONE[c.status as keyof typeof STATUS_TONE] ?? "neutral"}>
                  {t(`status.${c.status}`)}
                </Badge>
              </p>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("me.leave")}</CardTitle>
          <CardDescription>{t("me.leaveHint")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <ActionForm action={requestLeave} className="grid gap-4 sm:grid-cols-2">
            <input type="hidden" name="orgSlug" value={slug} />
            <div className="flex flex-col gap-2">
              <Label htmlFor="leave-kind">{t("me.kind")}</Label>
              <Select id="leave-kind" name="kind" defaultValue="annual_leave">
                {(["annual_leave", "unpaid", "other"] as const).map((k) => (
                  <option key={k} value={k}>
                    {t(`leaveKinds.${k}`)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="hidden sm:block" />
            <div className="flex flex-col gap-2">
              <Label htmlFor="leave-from">{t("me.from")}</Label>
              <Input id="leave-from" name="startsOn" type="date" required min={today} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="leave-to">{t("me.to")}</Label>
              <Input id="leave-to" name="endsOn" type="date" required min={today} />
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="leave-note">{t("me.note")}</Label>
              <Input id="leave-note" name="note" maxLength={300} />
            </div>
            <SubmitButton size="md" className="sm:justify-self-start">
              {t("me.requestLeave")}
            </SubmitButton>
          </ActionForm>
          {(leave.data ?? []).length ? (
            <ul className="divide-border flex flex-col divide-y">
              {(leave.data ?? []).map((l) => (
                <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 text-sm">
                  <span className="font-semibold">
                    {formatDate(l.starts_on)}
                    {l.ends_on !== l.starts_on ? ` – ${formatDate(l.ends_on)}` : ""}
                  </span>
                  <span className="text-muted-foreground">{t(`leaveKinds.${l.kind}`)}</span>
                  <Badge tone={STATUS_TONE[l.status as keyof typeof STATUS_TONE] ?? "neutral"}>
                    {t(`status.${l.status}`)}
                  </Badge>
                  {l.decision_note ? <span className="w-full">{l.decision_note}</span> : null}
                  {l.status === "pending" || (l.status === "approved" && l.starts_on > today) ? (
                    <ActionForm action={cancelLeave} className="ml-auto">
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="leaveId" value={l.id} />
                      <SubmitButton size="sm" variant="secondary">
                        {t("me.cancel")}
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("me.availability")}</CardTitle>
          <CardDescription>{t("me.availabilityHint")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {(availability.data ?? []).length ? (
            <ul className="divide-border flex flex-col divide-y">
              {(availability.data ?? []).map((a) => (
                <li key={a.id} className="flex items-center gap-3 py-2 text-sm">
                  <span className="w-28 font-semibold">{tw(String(a.weekday))}</span>
                  <span>
                    {a.start_time
                      ? `${a.start_time.slice(0, 5)}–${a.end_time?.slice(0, 5)}`
                      : t("notAvailableAllDay")}
                    {a.note ? ` · ${a.note}` : ""}
                  </span>
                  <ActionForm action={removeAvailability} className="ml-auto">
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="availabilityId" value={a.id} />
                    <SubmitButton size="sm" variant="ghost">
                      {t("me.remove")}
                    </SubmitButton>
                  </ActionForm>
                </li>
              ))}
            </ul>
          ) : null}
          <ActionForm action={addAvailability} className="grid gap-4 sm:grid-cols-2">
            <input type="hidden" name="orgSlug" value={slug} />
            <div className="flex flex-col gap-2">
              <Label htmlFor="av-day">{t("me.weekday")}</Label>
              <Select id="av-day" name="weekday" defaultValue="1">
                {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                  <option key={d} value={d}>
                    {tw(String(d))}
                  </option>
                ))}
              </Select>
            </div>
            <CheckboxTile name="allDay" value="on" label={t("me.allDay")} className="self-end" />
            <div className="flex flex-col gap-2">
              <Label htmlFor="av-start">{t("me.notFrom")}</Label>
              <Input id="av-start" name="start" type="time" />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="av-end">{t("me.notUntil")}</Label>
              <Input id="av-end" name="end" type="time" />
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="av-note">{t("me.note")}</Label>
              <Input
                id="av-note"
                name="note"
                maxLength={120}
                placeholder={t("me.availabilityNoteHint")}
              />
            </div>
            <SubmitButton size="md" className="sm:justify-self-start">
              {t("me.addAvailability")}
            </SubmitButton>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
