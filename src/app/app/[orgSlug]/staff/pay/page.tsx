import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ShowMoreRows } from "@/components/ui/show-more";
import { PageHeader } from "@/components/app-shell/page-header";
import { WorkforceTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { formatPence } from "@/core/money";
import { listTeam } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate, londonToday } from "@/core/time";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { TableScroll } from "@/components/ui/table-scroll";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/data-table";
import {
  DATE_RE,
  defaultPeriod,
  hours,
  loadPayroll,
  loadPayrollChecks,
  type PayrollCheck,
} from "@/modules/hr/payroll";
import { KeptFiles, MakeFile } from "@/modules/hr/components/pay-files";
import { extrasCount, type PayRunItem, type PayWaiting } from "@/modules/hr/pay-run";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.payPage");
  return { title: t("title") };
}

/** Pay rates for the team and the payroll export (pay.manage, after two-step sign-in). */
export default async function PayPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/staff/pay">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  requireModule(ws, "hr_pay");
  if (!can(ws, "pay.manage")) notFound();
  const t = await getTranslations("hr");
  const base = `/app/${ws.organisation.slug}/staff`;
  const self = `${base}/pay`;

  const timeOn = ws.enabledModules.has("time_attendance");
  // A period in the address is always for the payroll export (it came from its form).
  const view = timeOn && (sp.view === "payroll" || sp.run === "1") ? "payroll" : "rates";
  const header = (
    <>
      <PageHeader
        title={t("payPage.title")}
        description={t("payPage.description")}
        actions={
          <>
            <Button asChild variant="secondary">
              <Link href={`${self}/bands`}>{t("payPage.bands")}</Link>
            </Button>
            {ws.enabledModules.has("rota") ? (
              <Button asChild variant="secondary">
                <Link href={`${self}/sickness`}>{t("sickness.link")}</Link>
              </Button>
            ) : null}
          </>
        }
      />
      <WorkforceTabs ws={ws} />
    </>
  );
  if (!twoStepOk(ws)) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <MfaRequired next={view === "payroll" ? `${self}?view=payroll` : self} />
      </div>
    );
  }

  const today = londonToday();
  const def = defaultPeriod(today);
  const from = typeof sp.from === "string" && DATE_RE.test(sp.from) ? sp.from : def.from;
  const to = typeof sp.to === "string" && DATE_RE.test(sp.to) ? sp.to : def.to;
  const loc = typeof sp.location === "string" && sp.location ? sp.location : "";
  const showExport = sp.run === "1" && ws.enabledModules.has("time_attendance");

  const supabase = await createClient();
  const [team, { properties }, current, payroll, checks, kept, waiting, also] = await Promise.all([
    listTeam(ws),
    getCurrentProperty(ws),
    // Reading the rates is recorded in the HR access log, so only when they are shown.
    view === "rates"
      ? loaded(supabase.rpc("pay_current", { p_org: ws.organisation.id }))
      : Promise.resolve({ data: null }),
    showExport ? loadPayroll(supabase, ws, from, to, loc || null) : null,
    showExport ? loadPayrollChecks(supabase, ws, from, to, loc || null) : null,
    view === "payroll" ? supabase.rpc("pay_runs", { p_org: ws.organisation.id }) : null,
    showExport
      ? supabase.rpc("pay_extras_waiting", {
          p_org: ws.organisation.id,
          p_to: to,
          p_location: loc || null,
        })
      : null,
    showExport
      ? supabase.rpc("pay_file_overlap", {
          p_org: ws.organisation.id,
          p_from: from,
          p_to: to,
          p_location: loc || null,
        })
      : null,
  ]);
  const runs = kept?.data as unknown as PayRunItem[] | null | undefined;
  const blocking = (checks?.checks ?? []).filter((c) => c.severity === "block");
  const warnings = (checks?.checks ?? []).filter((c) => c.severity === "warn");
  const tc = t as unknown as (k: string, v?: Record<string, string | number>) => string;
  const checkText = (c: { key: string; detail: number | null; date: string | null }) =>
    tc(`checks.${c.key}`, {
      n: c.detail ?? 0,
      date: c.date ? formatDate(c.date) : "",
      minutes: c.detail === null ? "" : `${c.detail > 0 ? "+" : "−"}${Math.abs(c.detail)}`,
      // Minimum wage checks carry the hourly minimum in pence.
      minimum: c.detail === null ? "" : formatPence(c.detail),
    });
  const active = new Set(team.map((m) => m.membershipId));
  /** Where a pay rate is put right. Somebody who left has no page any more, only their pay. */
  const rateHref = (c: PayrollCheck) => {
    if (!["no_rate", "below_minimum"].includes(c.key) || c.membershipId === ws.membershipId)
      return null;
    if (active.has(c.membershipId)) return `${base}/${c.membershipId}?tab=pay`;
    const q = new URLSearchParams({ day: c.date ?? from, from, to, location: loc });
    return `${self}/left/${c.membershipId}?${q}`;
  };
  const MIN_WAGE_KEYS = new Set(["below_minimum", "min_wage_no_dob", "apprentice_year"]);
  const showsMinWage = [...blocking, ...warnings].some((c) => MIN_WAGE_KEYS.has(c.key));
  const rate = new Map((current.data ?? []).map((r) => [r.membership_id, r]));

  return (
    <div className="flex flex-col gap-6">
      {header}
      {timeOn ? (
        <LinkTabs
          label={t("payPage.title")}
          tabs={[
            { href: self, label: t("payPage.ratesTitle"), active: view === "rates" },
            {
              href: `${self}?view=payroll`,
              label: t("payroll.title"),
              active: view === "payroll",
            },
          ]}
        />
      ) : null}

      {view === "rates" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("payPage.ratesTitle")}</CardTitle>
            <CardDescription>{t("payPage.ratesHint")}</CardDescription>
          </CardHeader>
          <CardContent>
            <TableScroll>
              <Table>
                <TableHeader>
                  <tr>
                    <TableHead>{t("payPage.person")}</TableHead>
                    <TableHead>{t("pay.amount")}</TableHead>
                    <TableHead>{t("pay.from")}</TableHead>
                  </tr>
                </TableHeader>
                <ShowMoreRows as="tbody" columns={3}>
                  {/* Somebody lent from another property is paid there: left out, not "no rate". */}
                  {team
                    .filter((m) => m.inHrReach)
                    .map((m) => {
                      const r = rate.get(m.membershipId);
                      return (
                        <TableRow key={m.membershipId}>
                          <TableCell>
                            <Link
                              href={`${base}/${m.membershipId}?tab=pay`}
                              className="text-accent-text font-medium hover:underline"
                            >
                              {m.name}
                            </Link>
                          </TableCell>
                          <TableCell>
                            {r ? (
                              t(r.pay_type === "salary" ? "pay.perYear" : "pay.perHour", {
                                amount: formatPence(r.amount_pence),
                              })
                            ) : (
                              <span className="text-muted-foreground">{t("payPage.noRate")}</span>
                            )}
                          </TableCell>
                          <TableCell>{r ? formatDate(r.effective_from) : ""}</TableCell>
                        </TableRow>
                      );
                    })}
                </ShowMoreRows>
              </Table>
            </TableScroll>
          </CardContent>
        </Card>
      ) : null}

      {view === "payroll" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("payroll.title")}</CardTitle>
            <CardDescription>{t("payroll.hint")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <form method="get" className="grid gap-4 sm:grid-cols-4 sm:items-end">
              <input type="hidden" name="run" value="1" />
              <Field id="from" label={t("payroll.from")}>
                <Input type="date" name="from" defaultValue={from} required />
              </Field>
              <Field id="to" label={t("payroll.to")}>
                <Input type="date" name="to" defaultValue={to} required />
              </Field>
              <Field id="location" label={t("payroll.property")}>
                <Select name="location" defaultValue={loc}>
                  <option value="">{t("payroll.allProperties")}</option>
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Button type="submit">{t("payroll.show")}</Button>
            </form>

            {payroll?.error ? (
              <Alert tone="danger">
                {payroll.error === "generic" ? t("errors.export") : payroll.error}
              </Alert>
            ) : null}
            {checks && !checks.error ? (
              <section aria-labelledby="checks-title" className="flex flex-col gap-3">
                <h3 id="checks-title" className="font-semibold">
                  {t("checks.title")}
                </h3>
                {blocking.length === 0 && warnings.length === 0 ? (
                  <Alert tone="success">{t("checks.ready")}</Alert>
                ) : null}
                {blocking.length ? (
                  <Alert
                    tone="danger"
                    title={t("checks.blockingTitle", { count: blocking.length })}
                  >
                    <ul className="mt-1 list-disc pl-5">
                      {blocking.map((c, i) => {
                        const href = rateHref(c);
                        return (
                          <li key={i}>
                            {c.name}: {checkText(c)}
                            {href ? (
                              <>
                                {" "}
                                <Link
                                  href={href}
                                  className="font-semibold underline underline-offset-4"
                                >
                                  {t(c.key === "no_rate" ? "checks.addRate" : "checks.changeRate")}
                                  <span className="sr-only">, {c.name}</span>
                                </Link>
                              </>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  </Alert>
                ) : null}
                {warnings.length ? (
                  <Alert
                    tone="warning"
                    title={t("checks.warningsTitle", { count: warnings.length })}
                  >
                    <ul className="mt-1 list-disc pl-5">
                      {warnings.map((c, i) => (
                        <li key={i}>
                          {c.name}: {checkText(c)}
                        </li>
                      ))}
                    </ul>
                  </Alert>
                ) : null}
                {showsMinWage ? (
                  <p className="text-muted-foreground text-sm">{t("checks.notLegalAdvice")}</p>
                ) : null}
                <p className="text-muted-foreground text-sm">
                  {/* Timesheets needs time.manage, which pay access does not include. */}
                  {can(ws, "time.manage") ? (
                    <Link
                      href={`/app/${ws.organisation.slug}/rota/timesheets`}
                      className="text-accent-text font-semibold hover:underline"
                    >
                      {t("checks.fixLink")}
                    </Link>
                  ) : (
                    t("checks.fixByOthers")
                  )}
                </p>
              </section>
            ) : null}
            {payroll && !payroll.error ? (
              payroll.rows.length ? (
                <>
                  <TableScroll>
                    <Table>
                      <TableHeader>
                        <tr>
                          <TableHead>{t("payPage.person")}</TableHead>
                          <TableHead>{t("payroll.payrollId")}</TableHead>
                          <TableHead>{t("payroll.contracted")}</TableHead>
                          <TableHead>{t("payroll.rotaHours")}</TableHead>
                          <TableHead>{t("payroll.hours")}</TableHead>
                          <TableHead>{t("payroll.trainingHours")}</TableHead>
                          <TableHead>{t("payroll.leaveHours")}</TableHead>
                          <TableHead>{t("payroll.rate")}</TableHead>
                          <TableHead>{t("payroll.gross")}</TableHead>
                          <TableHead>{t("payroll.salaryPeriod")}</TableHead>
                          <TableHead>{t("payroll.holidayPay")}</TableHead>
                          <TableHead>{t("payroll.holiday")}</TableHead>
                          <TableHead>{t("payroll.sickDays")}</TableHead>
                          <TableHead>{t("payroll.ssp")}</TableHead>
                          <TableHead>{t("payroll.unapproved")}</TableHead>
                        </tr>
                      </TableHeader>
                      <TableBody>
                        {payroll.rows.map((r) => (
                          <TableRow key={r.membershipId}>
                            <TableCell className="font-medium">{r.name}</TableCell>
                            <TableCell>{r.payrollId ?? "—"}</TableCell>
                            <TableCell>{r.contractedHours ?? "—"}</TableCell>
                            <TableCell>{hours(r.rotaMinutes)}</TableCell>
                            <TableCell>{hours(r.paidMinutes)}</TableCell>
                            <TableCell>
                              {r.trainingMinutes ? hours(r.trainingMinutes) : "—"}
                            </TableCell>
                            <TableCell>{r.leaveMinutes ? hours(r.leaveMinutes) : "—"}</TableCell>
                            <TableCell>
                              {r.ratePence
                                ? formatPence(r.ratePence)
                                : r.payType === "salary"
                                  ? t("pay.salary")
                                  : "—"}
                            </TableCell>
                            <TableCell>
                              {r.payType === "hourly" || r.grossPence + r.leavePence > 0
                                ? formatPence(r.grossPence + r.leavePence)
                                : "—"}
                            </TableCell>
                            <TableCell>
                              {r.salaryPeriodPence ? formatPence(r.salaryPeriodPence) : "—"}
                            </TableCell>
                            <TableCell>
                              {r.holidayRatePence !== null ? (
                                <>
                                  {formatPence(r.holidayPence)}
                                  <span className="text-muted-foreground block text-sm">
                                    {t("payroll.holidayRate", {
                                      amount: formatPence(r.holidayRatePence),
                                      weeks: r.holidayWeeks ?? 0,
                                    })}
                                  </span>
                                </>
                              ) : r.holidayWeeks === 0 ? (
                                t("payroll.holidayRateNone")
                              ) : (
                                "—"
                              )}
                            </TableCell>
                            <TableCell>
                              {t(`payroll.basis.${r.holidayBasis}`)}
                              {r.rolledUpPence ? (
                                <span className="text-muted-foreground block text-sm">
                                  {t("payroll.rolledUp", { amount: formatPence(r.rolledUpPence) })}
                                </span>
                              ) : null}
                            </TableCell>
                            <TableCell>{r.sickDays || "—"}</TableCell>
                            <TableCell>
                              {r.sspEstimatePence !== null
                                ? formatPence(r.sspEstimatePence)
                                : r.sickDays
                                  ? t("payroll.sspNone")
                                  : "—"}
                              {r.sspNotes.map((n) => (
                                <span key={n} className="text-muted-foreground block text-xs">
                                  {t(`payroll.sspWhy.${n}`)}
                                </span>
                              ))}
                            </TableCell>
                            <TableCell>{r.unapproved || ""}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableScroll>
                  {blocking.length || checks?.error ? (
                    <p className="flex flex-wrap items-center gap-2 text-sm">
                      <strong className="text-(--danger-text)">{t("checks.blocked")}</strong>
                      {t("checks.blockedHint")}
                    </p>
                  ) : (
                    <MakeFile
                      orgSlug={ws.organisation.slug}
                      from={from}
                      to={to}
                      loc={loc}
                      runs={runs ?? null}
                      waiting={(waiting?.data ?? null) as unknown as PayWaiting | null}
                      overlaps={also?.data ?? null}
                    />
                  )}
                </>
              ) : (
                <>
                  <EmptyState title={t("payroll.empty")} />
                  {/* A bonus or tips can still be paid when nobody has hours. */}
                  {extrasCount(waiting?.data as unknown as PayWaiting | null) &&
                  !blocking.length &&
                  !checks?.error ? (
                    <MakeFile
                      orgSlug={ws.organisation.slug}
                      from={from}
                      to={to}
                      loc={loc}
                      runs={runs ?? null}
                      waiting={waiting?.data as unknown as PayWaiting}
                      overlaps={also?.data ?? null}
                    />
                  ) : null}
                </>
              )
            ) : null}
            <p className="text-muted-foreground text-sm">{t("payroll.disclaimer")}</p>
            <p className="text-muted-foreground text-sm">{t("payroll.holidayNote")}</p>
            <p className="text-muted-foreground text-sm">{t("payroll.holidayRateNote")}</p>
            <p className="text-muted-foreground text-sm">{t("payroll.sspNote")}</p>
          </CardContent>
        </Card>
      ) : null}
      {view === "payroll" ? <KeptFiles base={self} runs={runs ?? null} /> : null}
    </div>
  );
}
