import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import { ActionRow, BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { addDays, formatDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { TipsForm } from "@/modules/hr/components/tips-form";
import { dropTips, markTipsPaid, reopenTips } from "@/modules/hr/tip-actions";
import { monthName, type TipPeriod, type TipsPage } from "@/modules/hr/tips";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.tips");
  return { title: t("title") };
}

/** One month of tips at one property: sharing while it is open, a record once it is confirmed. */
export default async function TipMonthPage({
  params,
}: PageProps<"/app/[orgSlug]/staff/tips/[id]">) {
  const { orgSlug, id } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  requireModule(ws, "hr_pay");
  if (!can(ws, "pay.manage") || !/^[0-9a-f-]{36}$/.test(id)) notFound();
  const t = await getTranslations("hr.tips");
  const slug = ws.organisation.slug;
  const self = `/app/${slug}/staff/tips`;
  const back = { href: self, label: t("back") };
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} back={back} />
        <MfaRequired next={`${self}/${id}`} />
      </div>
    );
  const supabase = await createClient();
  const [res, all] = await Promise.all([
    supabase.rpc("pay_tips_period", { p_id: id }),
    supabase.rpc("pay_tips", { p_org: ws.organisation.id }),
  ]);
  if (res.error?.code === "P0002" || res.error?.code === "42501") notFound();
  if (res.error || all.error)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} back={back} />
        <Alert tone="danger">{t("failed")}</Alert>
      </div>
    );
  const p = res.data as unknown as TipPeriod;
  const list = all.data as unknown as TipsPage;
  const today = londonToday();
  const month =
    p.part > 1 ? t("part", { month: monthName(p.month), n: p.part }) : monthName(p.month);
  const close = list.closes.find((c) => c.location_id === p.location_id && c.month === p.month);
  // A month can have parts: the daily close is about all of them together.
  const wholeMonth = list.periods
    .filter((x) => x.location_id === p.location_id && x.month === p.month)
    .reduce((a, x) => a + x.pence, 0);
  const nextMonth = `${addDays(`${p.month.slice(0, 7)}-28`, 4).slice(0, 7)}-01`;
  const shares = [...p.shares].sort((a, b) => a.person.localeCompare(b.person, "en-GB"));
  const hidden = (
    <>
      <input type="hidden" name="orgSlug" value={slug} />
      <input type="hidden" name="id" value={p.id} />
      <input type="hidden" name="version" value={p.version} />
    </>
  );
  const open = p.state === "open" && !!p.location_id;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`${t("title")}, ${month}`}
        description={`${p.place} · ${t("payBy", { date: formatDate(p.pay_by) })}`}
        back={back}
      />
      {close ? (
        <Alert tone={close.pence === wholeMonth ? "info" : "warning"} live={false}>
          {close.pence === wholeMonth
            ? t("closeSame")
            : t("closeOther", { amount: formatPence(close.pence) })}
        </Alert>
      ) : null}
      {open ? (
        <>
          <TipsForm
            key={p.version}
            period={p}
            positions={list.positions}
            orgSlug={slug}
            openFrom={p.over ? null : formatDate(nextMonth)}
          />
          {p.version > 0 && p.confirmed_at ? null : (
            <ActionForm action={dropTips}>
              {hidden}
              <SubmitButton variant="secondary" className="self-start max-md:w-full">
                {t("drop")}
              </SubmitButton>
            </ActionForm>
          )}
        </>
      ) : (
        <>
          {p.hours_changed ? (
            <Alert tone="warning" live={false}>
              {t("hoursChanged")}
            </Alert>
          ) : null}
          <TintBox
            heading="h2"
            tone="peach"
            title={t("sharesTitle")}
            count={formatPence(p.pence)}
            description={
              p.confirmed_by && p.confirmed_at
                ? t("confirmedBy", { name: p.confirmed_by, date: formatDate(p.confirmed_at) })
                : undefined
            }
          >
            <div className="divide-border border-border divide-y border-t">
              {shares.map((s) => (
                <ActionRow
                  key={s.id}
                  phoneFit
                  title={s.person}
                  meta={[
                    s.agency ? t("agency") : "",
                    s.minutes ? t("my.hours", { n: Math.round((s.minutes / 60) * 100) / 100 }) : "",
                    s.proposed_pence !== null && s.proposed_pence !== s.pence
                      ? `${t("worksOut")} ${formatPence(s.proposed_pence)}`
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  word={formatPence(s.pence)}
                />
              ))}
            </div>
            <FactRows
              phoneFit
              facts={[
                p.operator ? { label: t("operator"), value: p.operator } : null,
                p.reason ? { label: t("reasonOptional"), value: p.reason } : null,
                {
                  label: t("how"),
                  value:
                    p.paid_how === "payroll"
                      ? t("payroll")
                      : p.shared_by === "tronc"
                        ? t("otherTronc")
                        : t("other"),
                },
              ]}
            />
          </TintBox>
          {p.other_pence > 0 ? (
            <TintBox
              heading="h2"
              tone="mauve"
              title={t("outside")}
              description={t("outsideHint", { amount: formatPence(p.other_pence) })}
            >
              <BoxBody>
                {p.other_paid_on ? (
                  <p className="font-semibold">
                    {t("paidOn", { date: formatDate(p.other_paid_on) })}
                  </p>
                ) : null}
                <ActionForm action={markTipsPaid} className="md:max-w-xs">
                  {hidden}
                  <Field id="paid-on" label={t("markPaid")}>
                    <Input
                      type="date"
                      name="on"
                      required
                      max={today}
                      defaultValue={p.other_paid_on ?? today}
                    />
                  </Field>
                  <SubmitButton className="self-start max-md:w-full" variant="secondary">
                    {t("markPaidButton")}
                  </SubmitButton>
                </ActionForm>
              </BoxBody>
            </TintBox>
          ) : null}
          {p.state !== "confirmed" || !p.location_id ? null : p.in_file ? (
            <Alert tone="info" live={false}>
              {t("inFileNote")}
            </Alert>
          ) : p.other_paid_on ? null : (
            <TintBox heading="h2" tone="cream" title={t("reopen")} description={t("reopenHint")}>
              <OpenRows>
                <OpenRow title={t("reopen")}>
                  <ActionForm action={reopenTips} className="md:max-w-xl">
                    {hidden}
                    <Field id="reopen-reason" label={t("reopenReason")}>
                      <Input name="reason" required minLength={3} maxLength={300} />
                    </Field>
                    <SubmitButton variant="secondary" className="self-start max-md:w-full">
                      {t("reopen")}
                    </SubmitButton>
                  </ActionForm>
                </OpenRow>
              </OpenRows>
            </TintBox>
          )}
        </>
      )}
    </div>
  );
}
