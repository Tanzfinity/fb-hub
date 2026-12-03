import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { listTeam } from "@/core/people";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import { saveRotaPerson } from "@/modules/rota/actions";
import { addRegularShift, deleteRegularShift } from "@/modules/rota/regular-actions";
import { formatDate, londonToday } from "@/core/time";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("rota.people");
  return { title: t("title") };
}

/** Working Time settings per person: signed 48-hour opt-out and contracted hours. */
export default async function RotaPeoplePage({ params }: PageProps<"/app/[orgSlug]/rota/people">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "rota");
  if (!can(ws, "rota.manage")) notFound();
  const t = await getTranslations("rota.people");
  const tr = await getTranslations("rota");
  const tg = await getTranslations("rota.regular");
  const tw = await getTranslations("rota.weekdays");
  const supabase = await createClient();
  const org = ws.organisation.id;
  const [team, { current }, { data: settings }] = await Promise.all([
    listTeam(ws),
    getCurrentProperty(ws),
    supabase
      .from("rota_people")
      .select("membership_id, wtr_opt_out, opt_out_signed_on, contracted_hours, leave_days")
      .eq("organisation_id", org),
  ]);
  // Regular schedules and departments at the current property.
  const [{ data: regular }, { data: departments }] = current
    ? await Promise.all([
        supabase
          .from("rota_regular_shifts")
          .select(
            "id, membership_id, department_id, weekday, start_time, end_time, break_minutes, role_label, every_weeks, anchor_week, ends_on",
          )
          .eq("organisation_id", org)
          .eq("location_id", current.id)
          .order("weekday")
          .order("start_time"),
        supabase
          .from("departments")
          .select("id, name")
          .eq("organisation_id", org)
          .eq("location_id", current.id)
          .is("archived_at", null)
          .order("name"),
      ])
    : [{ data: [] }, { data: [] }];
  const deptName = new Map((departments ?? []).map((d) => [d.id, d.name]));
  const today = londonToday();
  const byId = new Map((settings ?? []).map((s) => [s.membership_id, s]));
  const people = team
    .filter((m) => !current || m.locationIds.includes(current.id))
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
  const slug = ws.organisation.slug;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        eyebrow={current ? `${ws.organisation.name} · ${current.name}` : ws.organisation.name}
        title={t("title")}
        description={t("description")}
        back={{ href: `/app/${slug}/rota`, label: tr("backToRota") }}
      />
      <Alert tone="info">{t("explainer")}</Alert>
      {people.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t("empty")}</p>
      ) : (
        people.map((p) => {
          const s = byId.get(p.membershipId);
          return (
            <Card key={p.membershipId}>
              <CardHeader>
                <CardTitle className="text-base">{p.name}</CardTitle>
                <CardDescription>{p.roleName}</CardDescription>
              </CardHeader>
              <CardContent>
                <ActionForm
                  action={saveRotaPerson}
                  className="grid gap-4 sm:grid-cols-4 sm:items-end"
                >
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="membershipId" value={p.membershipId} />
                  <CheckboxTile
                    name="optOut"
                    value="on"
                    label={t("optOut")}
                    defaultChecked={s?.wtr_opt_out ?? false}
                  />
                  <div className="flex flex-col gap-2">
                    <Label htmlFor={`signed-${p.membershipId}`}>{t("signedOn")}</Label>
                    <Input
                      id={`signed-${p.membershipId}`}
                      name="signedOn"
                      type="date"
                      defaultValue={s?.opt_out_signed_on ?? ""}
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor={`hours-${p.membershipId}`}>{t("contractedHours")}</Label>
                    <Input
                      id={`hours-${p.membershipId}`}
                      name="contractedHours"
                      type="number"
                      min={0}
                      max={80}
                      step={0.5}
                      defaultValue={s?.contracted_hours ?? ""}
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor={`leave-${p.membershipId}`}>{t("leaveDays")}</Label>
                    <Input
                      id={`leave-${p.membershipId}`}
                      name="leaveDays"
                      type="number"
                      min={0}
                      max={60}
                      step={0.5}
                      placeholder={t("leaveDaysDefault")}
                      defaultValue={s?.leave_days ?? ""}
                    />
                  </div>
                  <SubmitButton size="md" className="sm:col-span-4 sm:justify-self-start">
                    {t("save")}
                  </SubmitButton>
                </ActionForm>
                {current ? (
                  <section
                    aria-labelledby={`regular-${p.membershipId}`}
                    className="border-border mt-5 flex flex-col gap-3 border-t pt-4"
                  >
                    <h3 id={`regular-${p.membershipId}`} className="text-sm font-semibold">
                      {tg("title")}
                    </h3>
                    {(regular ?? []).filter((r) => r.membership_id === p.membershipId).length ? (
                      <ul className="flex flex-col gap-1">
                        {(regular ?? [])
                          .filter((r) => r.membership_id === p.membershipId)
                          .map((r) => (
                            <li key={r.id} className="flex flex-wrap items-center gap-2 text-sm">
                              <span className="font-semibold">{tw(String(r.weekday))}</span>
                              <span className="tabular-nums">
                                {r.start_time.slice(0, 5)}–{r.end_time.slice(0, 5)}
                              </span>
                              <span className="text-muted-foreground text-xs">
                                {[
                                  r.department_id ? deptName.get(r.department_id) : null,
                                  r.role_label,
                                  r.break_minutes ? tg("breakShort", { n: r.break_minutes }) : null,
                                  r.every_weeks === 2
                                    ? tg("fortnightly", { from: formatDate(r.anchor_week) })
                                    : tg("weekly"),
                                  r.ends_on ? tg("until", { date: formatDate(r.ends_on) }) : null,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                              <ActionForm action={deleteRegularShift} hideSuccess className="gap-0">
                                <input type="hidden" name="orgSlug" value={slug} />
                                <input type="hidden" name="regularId" value={r.id} />
                                <SubmitButton
                                  size="sm"
                                  variant="ghost"
                                  aria-label={tg("remove", {
                                    day: tw(String(r.weekday)),
                                    time: `${r.start_time.slice(0, 5)}–${r.end_time.slice(0, 5)}`,
                                  })}
                                >
                                  {tg("removeShort")}
                                </SubmitButton>
                              </ActionForm>
                            </li>
                          ))}
                      </ul>
                    ) : (
                      <p className="text-muted-foreground text-xs">{tg("none")}</p>
                    )}
                    <details>
                      <summary className="text-primary cursor-pointer text-sm font-semibold">
                        {tg("add")}
                      </summary>
                      <ActionForm
                        action={addRegularShift}
                        className="mt-3 grid gap-3 sm:grid-cols-4 sm:items-end"
                      >
                        <input type="hidden" name="orgSlug" value={slug} />
                        <input type="hidden" name="locationId" value={current.id} />
                        <input type="hidden" name="membershipId" value={p.membershipId} />
                        <div className="flex flex-col gap-1">
                          <Label htmlFor={`rg-day-${p.membershipId}`}>{tg("day")}</Label>
                          <Select id={`rg-day-${p.membershipId}`} name="weekday" defaultValue="1">
                            {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                              <option key={d} value={d}>
                                {tw(String(d))}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor={`rg-start-${p.membershipId}`}>{tg("start")}</Label>
                          <Input
                            id={`rg-start-${p.membershipId}`}
                            name="start"
                            type="time"
                            required
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor={`rg-end-${p.membershipId}`}>{tg("end")}</Label>
                          <Input id={`rg-end-${p.membershipId}`} name="end" type="time" required />
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor={`rg-break-${p.membershipId}`}>{tg("break")}</Label>
                          <Input
                            id={`rg-break-${p.membershipId}`}
                            name="breakMinutes"
                            type="number"
                            min={0}
                            max={600}
                            step={5}
                            defaultValue={0}
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor={`rg-dept-${p.membershipId}`}>{tg("department")}</Label>
                          <Select
                            id={`rg-dept-${p.membershipId}`}
                            name="departmentId"
                            defaultValue=""
                          >
                            <option value="">{tg("noDepartment")}</option>
                            {(departments ?? []).map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor={`rg-role-${p.membershipId}`}>{tg("role")}</Label>
                          <Input id={`rg-role-${p.membershipId}`} name="roleLabel" maxLength={60} />
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor={`rg-every-${p.membershipId}`}>{tg("repeat")}</Label>
                          <Select
                            id={`rg-every-${p.membershipId}`}
                            name="everyWeeks"
                            defaultValue="1"
                          >
                            <option value="1">{tg("everyWeek")}</option>
                            <option value="2">{tg("everyOtherWeek")}</option>
                          </Select>
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor={`rg-from-${p.membershipId}`}>{tg("firstWeek")}</Label>
                          <Input
                            id={`rg-from-${p.membershipId}`}
                            name="firstWeek"
                            type="date"
                            required
                            defaultValue={today}
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor={`rg-to-${p.membershipId}`}>{tg("endsOn")}</Label>
                          <Input id={`rg-to-${p.membershipId}`} name="endsOn" type="date" />
                        </div>
                        <SubmitButton size="md" className="sm:col-span-4 sm:justify-self-start">
                          {tg("save")}
                        </SubmitButton>
                      </ActionForm>
                    </details>
                  </section>
                ) : null}
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}
