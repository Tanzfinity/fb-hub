import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { salaryHourlyPence } from "@/modules/hr/pay-math";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Label, Select } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { formatPence } from "@/core/money";
import { can, type Workspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate, londonToday } from "@/core/time";
import { assertLoaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { saveHrDetails, setPayRate } from "../actions";
import { AskPayForm } from "./ask-pay-form";
import { RevealNi } from "./reveal-ni";

type Personal = {
  legal_name: string | null;
  date_of_birth: string | null;
  ni_masked: string | null;
  address_line1: string | null;
  address_line2: string | null;
  town: string | null;
  postcode: string | null;
  emergency_name: string | null;
  emergency_relationship: string | null;
  emergency_phone: string | null;
  payroll_id: string | null;
  is_self: boolean;
};

/**
 * Personal details and pay on a person's profile. Shown to the person
 * themselves, to HR (hr.view) and to pay managers (pay.manage); the last two
 * only after two-step sign-in. The database enforces and logs the same rules.
 * `left`: somebody who no longer works here. Only their pay, with the day a rate is missing from.
 */
export async function HrPanel({
  ws,
  membershipId,
  left,
}: {
  ws: Workspace;
  membershipId: string;
  left?: { from: string; path: string };
}) {
  if (!ws.enabledModules.has("hr_pay")) return null;
  const self = membershipId === ws.membershipId;
  const hr = can(ws, "hr.view");
  const pay = can(ws, "pay.manage");
  const showPersonal = !left && (self || hr);
  const showPay = self || pay;
  if (!showPersonal && !showPay) return null;

  const t = await getTranslations("hr");
  const slug = ws.organisation.slug;
  const path = left?.path ?? `/app/${slug}/staff/${membershipId}?tab=pay`;
  const verified = twoStepOk(ws);
  const personalAllowed = showPersonal && (self || verified);
  const payAllowed = showPay && (self || verified);
  const payEditable = pay && !self && verified;

  const supabase = await createClient();
  const [personalRes, historyRes, contractRes, secondRes] = await Promise.all([
    personalAllowed ? supabase.rpc("hr_get_personal", { p_membership: membershipId }) : null,
    payAllowed ? supabase.rpc("pay_history", { p_membership: membershipId }) : null,
    payAllowed
      ? supabase
          .from("rota_people")
          .select("contracted_hours")
          .eq("membership_id", membershipId)
          .maybeSingle()
      : null,
    payEditable ? supabase.rpc("pay_second_person", { p_org: ws.organisation.id }) : null,
  ]);
  // Somebody of a property they don't look after: the same answer as nobody.
  if (left && historyRes?.error?.code === "42501") notFound();
  assertLoaded(personalRes, historyRes, contractRes, secondRes);
  const p = (personalRes?.data ?? null) as Personal | null;
  const history = historyRes?.data ?? [];
  // The rate in force today; a salary is costed for budgets at yearly ÷ 52 ÷ contracted hours.
  const today = londonToday();
  const current = history
    .filter((r) => r.effective_from <= today)
    .reduce<(typeof history)[number] | null>(
      (a, r) => (!a || r.effective_from > a.effective_from ? r : a),
      null,
    );
  const weeklyHours =
    contractRes?.data?.contracted_hours == null ? null : Number(contractRes.data.contracted_hours);
  const salaryHourly =
    current?.pay_type === "salary" ? salaryHourlyPence(current.amount_pence, weeklyHours) : null;
  const canSetPayrollId = hr && verified;

  // Someone else's record before two-step sign-in: one message for everything on this tab.
  if (!self && !verified)
    return (
      <MfaRequired
        next={path}
        title={[showPersonal ? t("personal.title") : null, showPay ? t("pay.title") : null]
          .filter(Boolean)
          .join(" · ")}
      />
    );

  return (
    <>
      {showPersonal ? (
        personalAllowed && p ? (
          <Card>
            <CardHeader>
              <CardTitle>{t("personal.title")}</CardTitle>
              <CardDescription>
                {self ? t("personal.selfHint") : t("personal.hrHint")}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {p.ni_masked ? (
                // Outside the details form: forms cannot be nested.
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span>
                    {t("personal.niStored")} <span className="font-mono">{p.ni_masked}</span>
                  </span>
                  <RevealNi orgSlug={slug} membershipId={membershipId} />
                </div>
              ) : null}
              <ActionForm
                action={saveHrDetails}
                className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
              >
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="membershipId" value={membershipId} />
                <Field
                  id="legal_name"
                  label={t("personal.legalName")}
                  hint={t("personal.legalNameHint")}
                >
                  <Input
                    name="legal_name"
                    maxLength={120}
                    defaultValue={p.legal_name ?? ""}
                    autoComplete="name"
                  />
                </Field>
                <Field id="date_of_birth" label={t("personal.dob")} hint={t("personal.dobHint")}>
                  <Input
                    type="date"
                    name="date_of_birth"
                    defaultValue={p.date_of_birth ?? ""}
                    max={londonToday()}
                  />
                </Field>
                <div className="flex flex-col gap-2">
                  <Field
                    id="ni"
                    label={t("personal.ni")}
                    hint={p.ni_masked ? t("personal.niKeepHint") : t("personal.niHint")}
                  >
                    <Input
                      name="ni"
                      maxLength={13}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={p.ni_masked ?? "AB 12 34 56 C"}
                      className="font-mono uppercase"
                    />
                  </Field>
                  {p.ni_masked ? (
                    <Label className="flex min-h-11 items-center gap-2 text-sm font-normal">
                      <input type="checkbox" name="clearNi" className="accent-primary size-5" />
                      {t("personal.niClear")}
                    </Label>
                  ) : null}
                </div>
                <Field id="address_line1" label={t("personal.address1")}>
                  <Input
                    name="address_line1"
                    maxLength={120}
                    defaultValue={p.address_line1 ?? ""}
                    autoComplete="address-line1"
                  />
                </Field>
                <Field id="address_line2" label={t("personal.address2")}>
                  <Input
                    name="address_line2"
                    maxLength={120}
                    defaultValue={p.address_line2 ?? ""}
                    autoComplete="address-line2"
                  />
                </Field>
                <Field id="town" label={t("personal.town")}>
                  <Input
                    name="town"
                    maxLength={80}
                    defaultValue={p.town ?? ""}
                    autoComplete="address-level2"
                  />
                </Field>
                <Field id="postcode" label={t("personal.postcode")}>
                  <Input
                    name="postcode"
                    maxLength={10}
                    defaultValue={p.postcode ?? ""}
                    autoComplete="postal-code"
                    className="uppercase"
                  />
                </Field>
                <Field id="emergency_name" label={t("personal.emergencyName")}>
                  <Input
                    name="emergency_name"
                    maxLength={120}
                    defaultValue={p.emergency_name ?? ""}
                  />
                </Field>
                <Field id="emergency_relationship" label={t("personal.emergencyRelationship")}>
                  <Input
                    name="emergency_relationship"
                    maxLength={60}
                    defaultValue={p.emergency_relationship ?? ""}
                  />
                </Field>
                <Field id="emergency_phone" label={t("personal.emergencyPhone")}>
                  <Input
                    type="tel"
                    name="emergency_phone"
                    maxLength={30}
                    defaultValue={p.emergency_phone ?? ""}
                  />
                </Field>
                {canSetPayrollId ? (
                  <Field
                    id="payroll_id"
                    label={t("personal.payrollId")}
                    hint={t("personal.payrollIdHint")}
                  >
                    <Input name="payroll_id" maxLength={40} defaultValue={p.payroll_id ?? ""} />
                  </Field>
                ) : (
                  <input type="hidden" name="payroll_id" value={p.payroll_id ?? ""} />
                )}
                <p className="text-muted-foreground text-sm sm:col-span-full">
                  {t("personal.notStored")}
                </p>
                <SubmitButton className="self-start">{t("personal.save")}</SubmitButton>
              </ActionForm>
            </CardContent>
          </Card>
        ) : null
      ) : null}

      {showPay ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("pay.title")}</CardTitle>
            <CardDescription>{self ? t("pay.selfHint") : t("pay.hint")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            {history.length ? (
              <table className="w-full">
                <thead>
                  <tr className="text-muted-foreground text-left">
                    <th className="py-1 pr-3 font-medium">{t("pay.from")}</th>
                    <th className="py-1 pr-3 font-medium">{t("pay.amount")}</th>
                    <th className="py-1 font-medium">{t("pay.note")}</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((r) => (
                    <tr key={r.id} className="border-border border-t">
                      <td className="py-2 pr-3">{formatDate(r.effective_from)}</td>
                      <td className="py-2 pr-3 font-semibold">
                        {t(r.pay_type === "salary" ? "pay.perYear" : "pay.perHour", {
                          amount: formatPence(r.amount_pence),
                        })}
                      </td>
                      <td className="text-muted-foreground py-2">{r.note ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-muted-foreground text-sm">{t("pay.none")}</p>
            )}
            {salaryHourly !== null && weeklyHours !== null ? (
              <p className="text-muted-foreground text-sm">
                {t("pay.salaryHourly", { amount: formatPence(salaryHourly), hours: weeklyHours })}
              </p>
            ) : current?.pay_type === "salary" && !self && can(ws, "rota.manage") ? (
              // Only people who can read and set contracted hours are told they are missing.
              <p className="text-muted-foreground text-sm">{t("pay.salaryNoHours")}</p>
            ) : null}
            {payEditable && secondRes?.data === true ? (
              <>
                <h3 className="font-semibold">{t("pay.askTitle")}</h3>
                <p className="text-muted-foreground text-sm">{t("pay.askHint")}</p>
                <AskPayForm
                  orgSlug={slug}
                  kind="rate"
                  membershipId={membershipId}
                  today={left?.from ?? londonToday()}
                />
              </>
            ) : payEditable ? (
              <ActionForm action={setPayRate} className="grid gap-4 sm:grid-cols-2">
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="membershipId" value={membershipId} />
                <Field id="payType" label={t("pay.type")}>
                  <Select name="payType" defaultValue="hourly">
                    <option value="hourly">{t("pay.hourly")}</option>
                    <option value="salary">{t("pay.salary")}</option>
                  </Select>
                </Field>
                <Field id="amount" label={t("pay.amountLabel")} hint={t("pay.amountHint")}>
                  <Input name="amount" inputMode="decimal" required maxLength={15} />
                </Field>
                <Field id="effectiveFrom" label={t("pay.from")}>
                  <Input
                    type="date"
                    name="effectiveFrom"
                    required
                    defaultValue={left?.from ?? londonToday()}
                  />
                </Field>
                <Field id="note" label={t("pay.note")}>
                  <Input name="note" maxLength={200} />
                </Field>
                <p className="text-muted-foreground text-sm sm:col-span-2">
                  {t("pay.minimumWage")}
                </p>
                <SubmitButton className="self-start">{t("pay.save")}</SubmitButton>
              </ActionForm>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
