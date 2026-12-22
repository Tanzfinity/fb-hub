import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { formatLongDate } from "@/core/time";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import {
  addRequirement,
  deleteTemplate,
  removeRequirement,
  saveRotaSettings,
  saveValidationRules,
} from "@/modules/rota/planning-actions";
import { LEVELS, readRules, RULES } from "@/modules/rota/checks";
import { createTag, deleteTag, setPersonTags } from "@/modules/rota/tag-actions";
import { CalendarSettings } from "@/modules/rota/components/calendar-settings";
import { listTeam } from "@/core/people";
import { DEPARTMENT_COLOURS, deptClass } from "@/core/department-colours";
import {
  DEFAULT_LATE_ALERT_MINUTES,
  DEFAULT_REMINDER_HOURS,
  LATE_ALERT_MINUTES,
  REMINDER_HOURS,
} from "@/modules/rota/shift-notices";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("rota.planning");
  return { title: t("title") };
}

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/** Staffing levels, saved templates and rota settings for managers. */
export default async function RotaPlanningPage({
  params,
}: PageProps<"/app/[orgSlug]/rota/planning">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "rota");
  if (!can(ws, "rota.manage")) notFound();
  const t = await getTranslations("rota.planning");
  const tr = await getTranslations("rota");
  const tw = await getTranslations("rota.weekdays");
  const tm = await getTranslations("rota.months");
  const supabase = await createClient();
  const org = ws.organisation.id;
  const slug = ws.organisation.slug;
  const { current } = await getCurrentProperty(ws);
  const none = Promise.resolve({ data: [] as never[] });
  const [requirements, templates, departments, settings, tags, tagMembers, team] =
    await Promise.all([
      current
        ? supabase
            .from("staffing_requirements")
            .select("id, weekday, start_time, end_time, headcount, department_id, role_label")
            .eq("organisation_id", org)
            .eq("location_id", current.id)
            .order("weekday")
            .order("start_time")
        : none,
      current
        ? supabase
            .from("rota_templates")
            .select("id, name, created_at")
            .eq("organisation_id", org)
            .eq("location_id", current.id)
            .order("name")
        : none,
      current
        ? supabase
            .from("departments")
            .select("id, name")
            .eq("organisation_id", org)
            .eq("location_id", current.id)
            .is("archived_at", null)
            .order("name")
        : none,
      supabase
        .from("rota_settings")
        .select(
          "swaps_need_approval, availability_needs_approval, leave_year_start_month, default_leave_days, rolled_up_holiday_pay, holiday_pay_period, validation_rules, covers_per_labour_hour, reminder_hours, late_alert_minutes",
        )
        .eq("organisation_id", org)
        .maybeSingle(),
      supabase
        .from("rota_tags")
        .select("id, name, colour")
        .eq("organisation_id", org)
        .order("name"),
      fetchAll((a, b) =>
        supabase
          .from("rota_tag_members")
          .select("tag_id, membership_id")
          .eq("organisation_id", org)
          .order("tag_id")
          .order("membership_id")
          .range(a, b),
      ),
      listTeam(ws),
    ]);
  const tagsOf = new Map<string, Set<string>>();
  for (const m of tagMembers.data ?? [])
    tagsOf.set(m.membership_id, (tagsOf.get(m.membership_id) ?? new Set()).add(m.tag_id));
  const tc = await getTranslations("departmentColours");
  const dept = new Map((departments.data ?? []).map((d) => [d.id, d.name]));
  const s = settings.data ?? {
    swaps_need_approval: true,
    availability_needs_approval: false,
    leave_year_start_month: 1,
    default_leave_days: 28,
    rolled_up_holiday_pay: false,
    holiday_pay_period: "monthly" as const,
    reminder_hours: DEFAULT_REMINDER_HOURS,
    late_alert_minutes: DEFAULT_LATE_ALERT_MINUTES,
  };
  const orgWide = can(ws, "locations.access_all");
  const rules = readRules(settings.data?.validation_rules);
  const th = await getTranslations("rota.history.rules");
  const tx = await getTranslations("rota.board.explain");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        kicker={[formatLongDate(new Date()), current?.name].filter(Boolean).join(" · ")}
        title={t("title")}
        description={t("description")}
        back={{ href: `/app/${slug}/rota`, label: tr("backToRota") }}
      />

      {current ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("levels.title")}</CardTitle>
            <CardDescription>{t("levels.hint")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            {(requirements.data ?? []).length ? (
              <ul className="divide-border flex flex-col divide-y">
                {(requirements.data ?? []).map((r) => (
                  <li
                    key={r.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm"
                  >
                    <span className="w-12 font-semibold">{tw(String(r.weekday))}</span>
                    <span className="tabular-nums">
                      {r.start_time.slice(0, 5)}–{r.end_time.slice(0, 5)}
                    </span>
                    <span>
                      {t("levels.line", {
                        n: r.headcount,
                        who:
                          r.role_label ??
                          (r.department_id ? dept.get(r.department_id) : null) ??
                          t("levels.anyone"),
                      })}
                    </span>
                    <ActionForm action={removeRequirement} className="ml-auto">
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="requirementId" value={r.id} />
                      <SubmitButton size="sm" variant="ghost">
                        {t("remove")}
                      </SubmitButton>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground text-sm">{t("levels.none")}</p>
            )}
            <ActionForm action={addRequirement} className="grid gap-4 sm:grid-cols-2">
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="locationId" value={current.id} />
              <fieldset className="sm:col-span-2">
                <legend className="mb-2 text-sm font-medium">{t("levels.days")}</legend>
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
                  {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                    <CheckboxTile key={d} name="weekdays" value={String(d)} label={tw(String(d))} />
                  ))}
                </div>
              </fieldset>
              <div className="flex flex-col gap-2">
                <Label htmlFor="req-start">{t("levels.from")}</Label>
                <Input id="req-start" name="start" type="time" required defaultValue="18:00" />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="req-end">{t("levels.until")}</Label>
                <Input id="req-end" name="end" type="time" required defaultValue="22:00" />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="req-count">{t("levels.people")}</Label>
                <Input
                  id="req-count"
                  name="headcount"
                  type="number"
                  min={1}
                  max={50}
                  required
                  defaultValue={2}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="req-dept">{t("levels.department")}</Label>
                <Select id="req-dept" name="departmentId" defaultValue="">
                  <option value="">{t("levels.anyDepartment")}</option>
                  {(departments.data ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-col gap-2 sm:col-span-2">
                <Label htmlFor="req-role">{t("levels.role")}</Label>
                <Input
                  id="req-role"
                  name="roleLabel"
                  maxLength={60}
                  placeholder={t("levels.roleHint")}
                />
              </div>
              <SubmitButton size="md" className="sm:justify-self-start">
                {t("levels.add")}
              </SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      {current ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("templates.title")}</CardTitle>
            <CardDescription>{t("templates.hint")}</CardDescription>
          </CardHeader>
          <CardContent>
            {(templates.data ?? []).length ? (
              <ul className="divide-border flex flex-col divide-y">
                {(templates.data ?? []).map((tpl) => (
                  <li key={tpl.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0 font-medium break-words">{tpl.name}</span>
                    <ActionForm action={deleteTemplate}>
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="templateId" value={tpl.id} />
                      <SubmitButton
                        size="sm"
                        variant="ghost"
                        className="h-auto min-h-9 py-1 whitespace-normal"
                      >
                        {t("templates.delete", { name: tpl.name })}
                      </SubmitButton>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground text-sm">{t("templates.none")}</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("settings.title")}</CardTitle>
          <CardDescription>
            {orgWide ? t("settings.hint") : t("settings.orgWideOnly")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={saveRotaSettings} className="grid gap-4 sm:grid-cols-2">
            <input type="hidden" name="orgSlug" value={slug} />
            <fieldset className="contents" disabled={!orgWide}>
              <CheckboxTile
                name="swapsNeedApproval"
                value="on"
                label={t("settings.swapsNeedApproval")}
                hint={t("settings.swapsHint")}
                defaultChecked={s.swaps_need_approval}
                className="sm:col-span-2"
              />
              <CheckboxTile
                name="availabilityNeedsApproval"
                value="on"
                label={t("settings.availabilityNeedsApproval")}
                hint={t("settings.availabilityHint")}
                defaultChecked={s.availability_needs_approval}
                className="sm:col-span-2"
              />
              <div className="flex flex-col gap-2">
                <Label htmlFor="leave-month">{t("settings.leaveYear")}</Label>
                <Select
                  id="leave-month"
                  name="leaveYearStartMonth"
                  defaultValue={String(s.leave_year_start_month)}
                >
                  {MONTHS.map((m) => (
                    <option key={m} value={m}>
                      {tm(String(m))}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="leave-days">{t("settings.leaveDays")}</Label>
                <Input
                  id="leave-days"
                  name="defaultLeaveDays"
                  type="number"
                  min={0}
                  max={60}
                  step={0.5}
                  defaultValue={s.default_leave_days}
                />
              </div>
              <p className="text-muted-foreground text-xs sm:col-span-2">
                {t("settings.leaveHint")}
              </p>
              <div className="flex flex-col gap-2">
                <Label htmlFor="pay-period">{t("settings.payPeriod")}</Label>
                <Select
                  id="pay-period"
                  name="holidayPayPeriod"
                  defaultValue={s.holiday_pay_period}
                  aria-describedby="pay-period-hint"
                >
                  <option value="monthly">{t("settings.payPeriodMonthly")}</option>
                  <option value="weekly">{t("settings.payPeriodWeekly")}</option>
                </Select>
                <p id="pay-period-hint" className="text-muted-foreground text-xs">
                  {t("settings.payPeriodHint")}
                </p>
              </div>
              <CheckboxTile
                name="rolledUpHolidayPay"
                value="on"
                label={t("settings.rolledUp")}
                hint={t("settings.rolledUpHint")}
                defaultChecked={s.rolled_up_holiday_pay}
                className="sm:col-span-2"
              />
              <p className="text-muted-foreground text-xs sm:col-span-2">
                {t("settings.holidayAccuracy")}
              </p>
              <div className="flex flex-col gap-2">
                <Label htmlFor="reminder-hours">{t("settings.reminderHours")}</Label>
                <Select
                  id="reminder-hours"
                  name="reminderHours"
                  defaultValue={String(s.reminder_hours)}
                  aria-describedby="reminder-hours-hint"
                >
                  {REMINDER_HOURS.map((h) => (
                    <option key={h} value={h}>
                      {h === 0
                        ? t("settings.reminderOff")
                        : t("settings.reminderBefore", { hours: h })}
                    </option>
                  ))}
                </Select>
                <p id="reminder-hours-hint" className="text-muted-foreground text-xs">
                  {t("settings.reminderHint")}
                </p>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="late-alert">{t("settings.lateAlert")}</Label>
                <Select
                  id="late-alert"
                  name="lateAlertMinutes"
                  defaultValue={String(s.late_alert_minutes)}
                  aria-describedby="late-alert-hint"
                >
                  {LATE_ALERT_MINUTES.map((m) => (
                    <option key={m} value={m}>
                      {m === 0
                        ? t("settings.lateAlertOff")
                        : t("settings.lateAlertAfter", { minutes: m })}
                    </option>
                  ))}
                </Select>
                <p id="late-alert-hint" className="text-muted-foreground text-xs">
                  {t("settings.lateAlertHint")}
                </p>
              </div>
              {orgWide ? (
                <SubmitButton size="md" className="sm:justify-self-start">
                  {t("settings.save")}
                </SubmitButton>
              ) : null}
            </fieldset>
          </ActionForm>
        </CardContent>
      </Card>

      {current ? (
        <CalendarSettings
          ws={ws}
          locationId={current.id}
          orgWide={orgWide}
          coversPerHour={settings.data?.covers_per_labour_hour ?? null}
        />
      ) : null}

      <Card id="tags">
        <CardHeader>
          <CardTitle>{t("tags.title")}</CardTitle>
          <CardDescription>{t("tags.hint")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {(tags.data ?? []).length ? (
            <ul className="flex flex-wrap gap-2" aria-label={t("tags.title")}>
              {(tags.data ?? []).map((tag) => (
                <li
                  key={tag.id}
                  className={`${deptClass(tag.colour)} border-border flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-2 text-sm`}
                >
                  <span className="dept-swatch inline-block size-2.5 rounded-full" aria-hidden />
                  {tag.name}
                  <ActionForm action={deleteTag} hideSuccess className="gap-0">
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="tagId" value={tag.id} />
                    <SubmitButton
                      size="sm"
                      variant="ghost"
                      aria-label={t("tags.delete", { name: tag.name })}
                      className="h-6 px-1.5 sm:h-6"
                    >
                      ×
                    </SubmitButton>
                  </ActionForm>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">{t("tags.none")}</p>
          )}
          <ActionForm action={createTag} className="flex-row flex-wrap items-end gap-3">
            <input type="hidden" name="orgSlug" value={slug} />
            <div className="flex flex-col gap-1">
              <Label htmlFor="tag-name">{t("tags.name")}</Label>
              <Input id="tag-name" name="name" required maxLength={40} className="w-56" />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="tag-colour">{t("tags.colour")}</Label>
              <Select id="tag-colour" name="colour" defaultValue="teal" className="w-40">
                {DEPARTMENT_COLOURS.map((c) => (
                  <option key={c} value={c}>
                    {tc(c)}
                  </option>
                ))}
              </Select>
            </div>
            <SubmitButton size="md">{t("tags.add")}</SubmitButton>
          </ActionForm>
          {(tags.data ?? []).length ? (
            <details>
              <summary className="text-primary cursor-pointer text-sm font-semibold">
                {t("tags.people")}
              </summary>
              <ul className="divide-border mt-2 flex flex-col divide-y">
                {team.map((p) => (
                  <li key={p.membershipId} className="py-2">
                    <ActionForm
                      action={setPersonTags}
                      className="flex-row flex-wrap items-center gap-x-4 gap-y-2"
                    >
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="membershipId" value={p.membershipId} />
                      <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <legend className="float-left mr-3 w-40 truncate text-sm font-semibold">
                          {p.name}
                        </legend>
                        {(tags.data ?? []).map((tag) => (
                          <label key={tag.id} className="flex items-center gap-1.5 text-sm">
                            <input
                              type="checkbox"
                              name="tagId"
                              value={tag.id}
                              defaultChecked={tagsOf.get(p.membershipId)?.has(tag.id) ?? false}
                              className="size-4"
                            />
                            {tag.name}
                          </label>
                        ))}
                      </fieldset>
                      <SubmitButton size="sm" variant="secondary">
                        {t("tags.save")}
                      </SubmitButton>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          <p className="text-muted-foreground text-xs">{t("tags.privacy")}</p>
        </CardContent>
      </Card>

      <Card id="checks">
        <CardHeader>
          <CardTitle>{t("rules.title")}</CardTitle>
          <CardDescription>{orgWide ? t("rules.hint") : t("settings.orgWideOnly")}</CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={saveValidationRules}>
            <input type="hidden" name="orgSlug" value={slug} />
            <fieldset className="flex flex-col gap-3" disabled={!orgWide}>
              <legend className="sr-only">{t("rules.title")}</legend>
              {RULES.map((r) => (
                <div
                  key={r}
                  className="border-border grid gap-2 border-b pb-3 sm:grid-cols-[1fr_12rem] sm:items-center"
                >
                  <div>
                    <Label htmlFor={`rule-${r}`}>{th(r)}</Label>
                    <p className="text-muted-foreground text-xs">{tx(r)}</p>
                  </div>
                  <Select id={`rule-${r}`} name={`rule_${r}`} defaultValue={rules[r]}>
                    {LEVELS.map((l) => (
                      <option key={l} value={l}>
                        {t(`rules.levels.${l}`)}
                      </option>
                    ))}
                  </Select>
                </div>
              ))}
              <p className="text-muted-foreground text-xs">{t("rules.levelsHint")}</p>
              {orgWide ? (
                <SubmitButton size="md" className="self-start">
                  {t("rules.save")}
                </SubmitButton>
              ) : null}
            </fieldset>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
