import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/app-shell/page-header";
import { LinkTabs } from "@/components/ui/link-tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Alert } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { RowPanel } from "@/components/forms/row-panel";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { assertLoaded } from "@/lib/supabase/loaded";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { listFormerPeople, listTeam } from "@/core/people";
import { addDays, formatDate, londonToday } from "@/core/time";
import { BANK_HOLIDAY_REGIONS } from "@/modules/rota/bank-holidays";
import { leaveYearNote } from "@/modules/rota/entitlement";
import { leaveYear } from "@/modules/rota/planning";
import {
  addBankHoliday,
  addLeaveType,
  addStandardBankHolidays,
  archiveLeaveType,
  deleteLeaveType,
  recordLeave,
  removeBankHoliday,
  saveLeaveSettings,
  saveLeaveType,
  withdrawRecordedLeave,
} from "@/modules/rota/leave-actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("rota.leave");
  return { title: t("title") };
}

type LeaveType = {
  id: string;
  name: string;
  pay_type: string;
  pay_multiplier: number;
  uses_allowance: boolean;
  counts_as_worked: boolean;
  needs_approval: boolean;
  staff_can_request: boolean;
  attendance_kind: string | null;
  reason_required: boolean;
  reason_prompt: string | null;
  archived_at: string | null;
};

/** Leave types, bank holidays and leave or absences recorded by managers. */
export default async function RotaLeavePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/rota/leave">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "rota");
  if (!can(ws, "rota.manage")) notFound();
  const sp = await searchParams;
  const t = await getTranslations("rota.leave");
  const tc = await getTranslations("common");
  const tr = await getTranslations("rota");
  const ta = await getTranslations("absence.report");
  const th = await getTranslations("holiday");
  const supabase = await createClient();
  const org = ws.organisation.id;
  const slug = ws.organisation.slug;
  const today = londonToday();
  const year = Number(today.slice(0, 4));
  const orgWide = can(ws, "locations.access_all");

  const [types, holidays, settings, recorded, team, former] = await Promise.all([
    supabase
      .from("leave_types")
      .select(
        "id, name, pay_type, pay_multiplier, uses_allowance, counts_as_worked, needs_approval, staff_can_request, attendance_kind, reason_required, reason_prompt, archived_at",
      )
      .eq("organisation_id", org)
      .order("sort_order")
      .order("name"),
    supabase
      .from("bank_holidays")
      .select("id, holiday_on, name")
      .eq("organisation_id", org)
      .gte("holiday_on", `${year}-01-01`)
      .lte("holiday_on", `${year + 1}-12-31`)
      .order("holiday_on"),
    supabase
      .from("rota_settings")
      .select("bank_holiday_region, leave_day_hours, leave_year_start_month")
      .eq("organisation_id", org)
      .maybeSingle(),
    supabase
      .from("leave_requests")
      .select("id, membership_id, leave_type_id, kind, starts_on, ends_on, note, status")
      .eq("organisation_id", org)
      .not("recorded_by", "is", null)
      .neq("status", "cancelled")
      .gte("ends_on", addDays(today, -60))
      .order("starts_on", { ascending: false })
      .limit(30),
    listTeam(ws),
    listFormerPeople(ws),
  ]);
  // Settings shown here can be saved: never defaults in place of ones that could not be read.
  assertLoaded(types, holidays, settings, recorded);
  const allTypes = (types.data ?? []) as LeaveType[];
  const active = allTypes.filter((x) => !x.archived_at);
  const typeName = new Map(allTypes.map((x) => [x.id, x.name]));
  const people = team.filter((p) => p.inReach && p.membershipId !== ws.membershipId);
  const personName = new Map([...former, ...team].map((p) => [p.membershipId, p.name]));
  const region = settings.data?.bank_holiday_region ?? "england_wales";
  const thisLeaveYear = leaveYear(today, settings.data?.leave_year_start_month ?? 1);
  const yearNote = (l: { kind: string; starts_on: string; ends_on: string }) => {
    const n =
      l.kind === "annual_leave"
        ? leaveYearNote({ startsOn: l.starts_on, endsOn: l.ends_on }, thisLeaveYear)
        : null;
    return n ? th(`countsIn.${n.part}`, { from: formatDate(n.from) }) : null;
  };
  const leaveDayHours = Number(settings.data?.leave_day_hours ?? 8);

  const payLabel = (x: LeaveType) =>
    x.pay_type === "paid"
      ? Number(x.pay_multiplier) === 1
        ? t("pay.paid")
        : t("pay.paidTimes", { n: Number(x.pay_multiplier) })
      : t(`pay.${x.pay_type}`);

  const typeFields = (x: LeaveType | null, prefix: string) => (
    <>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${prefix}-name`}>{t("fields.name")}</Label>
        <Input id={`${prefix}-name`} name="name" required maxLength={60} defaultValue={x?.name} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${prefix}-pay`}>{t("fields.pay")}</Label>
        <Select id={`${prefix}-pay`} name="payType" defaultValue={x?.pay_type ?? "paid"}>
          {(["paid", "unpaid", "statutory"] as const).map((p) => (
            <option key={p} value={p}>
              {t(`pay.${p}`)}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${prefix}-mult`}>{t("fields.multiplier")}</Label>
        <Input
          id={`${prefix}-mult`}
          name="payMultiplier"
          type="number"
          min={0}
          max={3}
          step={0.05}
          defaultValue={x ? Number(x.pay_multiplier) : 1}
          aria-describedby={`${prefix}-mult-hint`}
        />
        <p id={`${prefix}-mult-hint`} className="text-muted-foreground text-sm">
          {t("fields.multiplierHint")}
        </p>
      </div>
      <CheckboxTile
        name="usesAllowance"
        value="on"
        label={t("fields.usesAllowance")}
        hint={t("fields.usesAllowanceHint")}
        defaultChecked={x?.uses_allowance ?? false}
      />
      <CheckboxTile
        name="countsAsWorked"
        value="on"
        label={t("fields.countsAsWorked")}
        hint={t("fields.countsAsWorkedHint")}
        defaultChecked={x?.counts_as_worked ?? true}
      />
      <CheckboxTile
        name="needsApproval"
        value="on"
        label={t("fields.needsApproval")}
        defaultChecked={x?.needs_approval ?? true}
      />
      <CheckboxTile
        name="staffCanRequest"
        value="on"
        label={t("fields.staffCanRequest")}
        hint={t("fields.staffCanRequestHint")}
        defaultChecked={x?.staff_can_request ?? true}
      />
      <CheckboxTile
        name="reasonRequired"
        value="on"
        label={t("fields.reasonRequired")}
        hint={t("fields.reasonRequiredHint")}
        defaultChecked={x?.reason_required ?? false}
      />
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${prefix}-prompt`}>{t("fields.reasonPrompt")}</Label>
        <Input
          id={`${prefix}-prompt`}
          name="reasonPrompt"
          maxLength={120}
          defaultValue={x?.reason_prompt ?? ""}
          aria-describedby={`${prefix}-prompt-hint`}
        />
        <p id={`${prefix}-prompt-hint`} className="text-muted-foreground text-sm">
          {t("fields.reasonPromptHint")}
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${prefix}-att`}>{t("fields.attendance")}</Label>
        <Select id={`${prefix}-att`} name="attendanceKind" defaultValue={x?.attendance_kind ?? ""}>
          <option value="">{t("attendance.none")}</option>
          <option value="unplanned">{t("attendance.unplanned")}</option>
          <option value="no_show">{t("attendance.no_show")}</option>
        </Select>
      </div>
    </>
  );

  const TABS = ["record", "types", "bank"] as const;
  const tab = TABS.find((k) => k === sp.tab) ?? "record";
  const at = (k: string) => `/app/${slug}/rota/leave?tab=${k}`;
  const adding = orgWide && sp.new === "1";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        back={{ href: `/app/${slug}/rota`, label: tr("backToRota") }}
        actions={
          <Button asChild variant="secondary">
            <Link href={`/app/${slug}/rota/absence`}>{ta("open")}</Link>
          </Button>
        }
      />
      <LinkTabs
        label={t("title")}
        tabs={TABS.map((k) => ({ href: at(k), label: t(`tabs.${k}`), active: k === tab }))}
      />

      {tab === "record" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("record.title")}</CardTitle>
            <CardDescription>{t("record.hint")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <ActionForm action={recordLeave} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <input type="hidden" name="orgSlug" value={slug} />
              <div className="flex flex-col gap-2">
                <Label htmlFor="rec-person">{t("record.person")}</Label>
                <Select id="rec-person" name="membershipId" required defaultValue="">
                  <option value="" disabled>
                    {t("record.choose")}
                  </option>
                  {people.map((p) => (
                    <option key={p.membershipId} value={p.membershipId}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="rec-type">{t("record.type")}</Label>
                <Select id="rec-type" name="typeId" required defaultValue="">
                  <option value="" disabled>
                    {t("record.choose")}
                  </option>
                  {active.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="rec-from">{t("record.from")}</Label>
                <Input id="rec-from" name="startsOn" type="date" required defaultValue={today} />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="rec-to">{t("record.to")}</Label>
                <Input id="rec-to" name="endsOn" type="date" required defaultValue={today} />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="rec-hours">{t("record.hours")}</Label>
                <Input
                  id="rec-hours"
                  name="hours"
                  type="number"
                  min={0.25}
                  max={24}
                  step={0.25}
                  aria-describedby="rec-hours-hint"
                />
                <p id="rec-hours-hint" className="text-muted-foreground text-sm">
                  {t("record.hoursHint")}
                </p>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="rec-note">{t("record.note")}</Label>
                <Input id="rec-note" name="note" maxLength={300} aria-describedby="rec-note-hint" />
                <p id="rec-note-hint" className="text-muted-foreground text-sm">
                  {t("record.noteHint")}
                </p>
              </div>
              <div className="flex flex-col gap-1 sm:col-span-full">
                <label className="flex min-h-11 items-center gap-3">
                  <input
                    type="checkbox"
                    name="confirmCover"
                    className="accent-primary size-5"
                    aria-describedby="rec-cover-hint"
                  />
                  {t("record.confirmCover")}
                </label>
                <p id="rec-cover-hint" className="text-muted-foreground text-sm">
                  {t("record.confirmCoverHint")}
                </p>
              </div>
              <SubmitButton className="sm:col-span-full sm:justify-self-start">
                {t("record.submit")}
              </SubmitButton>
            </ActionForm>
            {(recorded.data ?? []).length ? (
              <div className="flex flex-col gap-2">
                <h3 className="font-semibold">{t("record.recent")}</h3>
                <ul className="divide-border flex flex-col divide-y">
                  {(recorded.data ?? []).map((l) => (
                    <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                      <span className="font-medium">
                        {personName.get(l.membership_id) ?? t("record.formerPerson")}
                      </span>
                      <span>{typeName.get(l.leave_type_id)}</span>
                      <span className="text-muted-foreground tabular-nums">
                        {formatDate(l.starts_on)}
                        {l.ends_on !== l.starts_on ? ` – ${formatDate(l.ends_on)}` : ""}
                      </span>
                      {yearNote(l) ? (
                        <span className="text-muted-foreground text-sm">{yearNote(l)}</span>
                      ) : null}
                      <ActionForm action={withdrawRecordedLeave} className="ml-auto">
                        <input type="hidden" name="orgSlug" value={slug} />
                        <input type="hidden" name="leaveId" value={l.id} />
                        <SubmitButton size="md" variant="ghost">
                          {t("record.withdraw")}
                        </SubmitButton>
                      </ActionForm>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {tab === "types" ? (
        <Card>
          <CardHeader
            action={
              orgWide && !adding ? (
                <Button asChild variant="secondary" size="md">
                  <Link href={`${at("types")}&new=1`}>{t("types.add")}</Link>
                </Button>
              ) : undefined
            }
          >
            <CardTitle>{t("types.title")}</CardTitle>
            <CardDescription>{orgWide ? t("types.hint") : t("orgWideOnly")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Alert tone="info">{t("types.noHealth")}</Alert>
            {adding ? (
              <ActionForm
                action={addLeaveType}
                className="border-border grid gap-4 border-b pb-6 sm:grid-cols-2 lg:grid-cols-3"
              >
                <input type="hidden" name="orgSlug" value={slug} />
                {typeFields(null, "new-type")}
                <div className="flex flex-wrap gap-2 sm:col-span-full">
                  <SubmitButton>{t("types.add")}</SubmitButton>
                  <Button asChild variant="secondary">
                    <Link href={at("types")}>{tc("cancel")}</Link>
                  </Button>
                </div>
              </ActionForm>
            ) : null}
            <ul className="divide-border flex flex-col divide-y">
              {allTypes.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <div className="min-w-0 flex-1 basis-60">
                    <p className="font-semibold">{x.name}</p>
                    <p className="text-muted-foreground text-sm">
                      {[
                        payLabel(x),
                        x.uses_allowance ? t("badges.allowance") : null,
                        x.needs_approval ? null : t("badges.noApproval"),
                        x.staff_can_request ? null : t("badges.managerOnly"),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  {x.archived_at ? <span className="font-bold">{t("badges.archived")}</span> : null}
                  {orgWide ? (
                    <RowPanel id={`type-${x.id}`} label={t("types.edit")} name={x.name}>
                      <div className="flex flex-col gap-4 pt-2 pb-4">
                        <ActionForm
                          action={saveLeaveType}
                          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
                        >
                          <input type="hidden" name="orgSlug" value={slug} />
                          <input type="hidden" name="typeId" value={x.id} />
                          {typeFields(x, x.id)}
                          <SubmitButton className="sm:col-span-full sm:justify-self-start">
                            {t("types.save")}
                          </SubmitButton>
                        </ActionForm>
                        <div className="flex flex-wrap gap-2">
                          <ActionForm action={archiveLeaveType}>
                            <input type="hidden" name="orgSlug" value={slug} />
                            <input type="hidden" name="typeId" value={x.id} />
                            <input type="hidden" name="restore" value={x.archived_at ? "1" : "0"} />
                            <SubmitButton size="md" variant="secondary">
                              {x.archived_at ? t("types.restore") : t("types.archive")}
                            </SubmitButton>
                          </ActionForm>
                          <ActionForm action={deleteLeaveType}>
                            <input type="hidden" name="orgSlug" value={slug} />
                            <input type="hidden" name="typeId" value={x.id} />
                            <SubmitButton size="md" variant="ghost">
                              {t("types.delete")}
                            </SubmitButton>
                          </ActionForm>
                        </div>
                      </div>
                    </RowPanel>
                  ) : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {tab === "bank" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("bank.title")}</CardTitle>
            <CardDescription>{orgWide ? t("bank.hint") : t("orgWideOnly")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <ActionForm action={saveLeaveSettings} className="grid gap-4 sm:grid-cols-2">
              <input type="hidden" name="orgSlug" value={slug} />
              <fieldset className="contents" disabled={!orgWide}>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="bh-region">{t("bank.region")}</Label>
                  <Select id="bh-region" name="region" defaultValue={region}>
                    {BANK_HOLIDAY_REGIONS.map((r) => (
                      <option key={r} value={r}>
                        {t(`regions.${r}`)}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="leave-day-hours">{t("bank.dayHours")}</Label>
                  <Input
                    id="leave-day-hours"
                    name="leaveDayHours"
                    type="number"
                    min={0.25}
                    max={24}
                    step={0.25}
                    defaultValue={leaveDayHours}
                    aria-describedby="leave-day-hours-hint"
                  />
                  <p id="leave-day-hours-hint" className="text-muted-foreground text-sm">
                    {t("bank.dayHoursHint")}
                  </p>
                </div>
                <SubmitButton className="sm:justify-self-start">
                  {t("bank.saveSettings")}
                </SubmitButton>
              </fieldset>
            </ActionForm>

            {orgWide ? (
              <div className="flex flex-wrap gap-2">
                {[year, year + 1].map((y) => (
                  <ActionForm key={y} action={addStandardBankHolidays}>
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="year" value={y} />
                    <SubmitButton size="md" variant="secondary">
                      {t("bank.addStandard", { year: y })}
                    </SubmitButton>
                  </ActionForm>
                ))}
              </div>
            ) : null}
            <Alert tone="warning">{t("bank.check")}</Alert>

            {(holidays.data ?? []).length ? (
              <ul className="divide-border flex flex-col divide-y">
                {(holidays.data ?? []).map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                    <span className="w-24 tabular-nums">{formatDate(h.holiday_on)}</span>
                    <span className="font-medium">{h.name}</span>
                    {orgWide ? (
                      <ActionForm action={removeBankHoliday} className="ml-auto">
                        <input type="hidden" name="orgSlug" value={slug} />
                        <input type="hidden" name="holidayId" value={h.id} />
                        <SubmitButton size="md" variant="ghost">
                          {t("bank.remove")}
                        </SubmitButton>
                      </ActionForm>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground text-sm">{t("bank.none")}</p>
            )}

            {orgWide ? (
              <ActionForm
                action={addBankHoliday}
                className="grid gap-4 sm:grid-cols-[auto_1fr_auto] sm:items-end"
              >
                <input type="hidden" name="orgSlug" value={slug} />
                <div className="flex flex-col gap-2">
                  <Label htmlFor="bh-date">{t("bank.date")}</Label>
                  <Input id="bh-date" name="date" type="date" required />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="bh-name">{t("bank.name")}</Label>
                  <Input id="bh-name" name="name" required maxLength={60} />
                </div>
                <SubmitButton variant="secondary">{t("bank.add")}</SubmitButton>
              </ActionForm>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
