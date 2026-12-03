import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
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
  const [requirements, templates, departments, settings] = await Promise.all([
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
        "swaps_need_approval, availability_needs_approval, leave_year_start_month, default_leave_days, validation_rules",
      )
      .eq("organisation_id", org)
      .maybeSingle(),
  ]);
  const dept = new Map((departments.data ?? []).map((d) => [d.id, d.name]));
  const s = settings.data ?? {
    swaps_need_approval: true,
    availability_needs_approval: false,
    leave_year_start_month: 1,
    default_leave_days: 28,
  };
  const orgWide = can(ws, "locations.access_all");
  const rules = readRules(settings.data?.validation_rules);
  const th = await getTranslations("rota.history.rules");
  const tx = await getTranslations("rota.board.explain");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        eyebrow={current ? `${ws.organisation.name} · ${current.name}` : ws.organisation.name}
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
                    <span className="font-medium">{tpl.name}</span>
                    <ActionForm action={deleteTemplate}>
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="templateId" value={tpl.id} />
                      <SubmitButton size="sm" variant="ghost">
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
              {orgWide ? (
                <SubmitButton size="md" className="sm:justify-self-start">
                  {t("settings.save")}
                </SubmitButton>
              ) : null}
            </fieldset>
          </ActionForm>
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
