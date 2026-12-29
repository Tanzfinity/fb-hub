import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Select } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { ActionRow, BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { askTipRecord } from "@/modules/hr/tip-actions";
import { lastMonths, monthName, type MyTips } from "@/modules/hr/tips";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.tips.my");
  return { title: t("title") };
}

/** The person's own tips: all tips of a place, their share, the policy, and the record they can ask for. */
export default async function MyTipsPage({ params }: PageProps<"/app/[orgSlug]/me/tips">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "hr_pay");
  const t = await getTranslations("hr.tips");
  const tl = await getTranslations("hr.letters.my");
  const slug = ws.organisation.slug;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("pay_my_tips", { p_org: ws.organisation.id });
  const d = data as unknown as MyTips;
  // Whole months that are over; the form is there once the first of them is.
  const months = lastMonths(londonToday(), 37, d?.first_month ?? "").slice(1);
  const options = months.map((m) => (
    <option key={m} value={m}>
      {monthName(m)}
    </option>
  ));
  return (
    <div className="flex w-full max-w-4xl flex-col gap-6">
      <PageHeader
        title={t("my.title")}
        description={t("my.description")}
        back={{ href: `/app/${slug}/me`, label: tl("me") }}
      />
      {error ? (
        <Alert tone="danger">{t("failed")}</Alert>
      ) : (
        <>
          <TintBox
            heading="h2"
            tone="peach"
            title={t("my.yours")}
            count={d.months.length}
            description={t("my.before")}
          >
            {d.months.length ? (
              <div className="divide-border border-border divide-y border-t">
                {d.months.map((m) => (
                  <ActionRow
                    key={`${m.month}-${m.place}-${m.part}`}
                    phoneFit
                    title={
                      m.part > 1
                        ? t("part", { month: monthName(m.month), n: m.part })
                        : monthName(m.month)
                    }
                    meta={
                      <>
                        {t("my.total", { place: m.place, amount: formatPence(m.total_pence) })}
                        <br />
                        {[
                          m.minutes
                            ? t("my.hours", { n: Math.round((m.minutes / 60) * 100) / 100 })
                            : "",
                          m.paid_on
                            ? t("my.paidOn", { date: formatDate(m.paid_on) })
                            : m.to_agency
                              ? t("my.toAgency")
                              : m.in_file
                                ? t("my.inFile")
                                : t("my.payBy", { date: formatDate(m.pay_by) }),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </>
                    }
                    word={formatPence(m.own_pence)}
                  />
                ))}
              </div>
            ) : (
              <EmptyState title={d.on ? t("my.none") : t("my.notOn")} />
            )}
          </TintBox>
          {d.policy ? (
            <TintBox
              heading="h2"
              tone="cream"
              title={t("my.policy")}
              description={t("consulted", {
                from: formatDate(d.policy.consulted_from),
                to: formatDate(d.policy.consulted_to),
              })}
            >
              <BoxBody>
                <p className="font-semibold break-words">{d.policy.title}</p>
                <p className="break-words whitespace-pre-line">{d.policy.summary}</p>
                {d.policy.document_id && ws.enabledModules.has("sop_library") ? (
                  <Link
                    href={`/app/${slug}/sops/${d.policy.document_id}`}
                    className="text-accent-text inline-flex min-h-11 items-center self-start font-semibold hover:underline"
                  >
                    {t("readPolicy")}
                  </Link>
                ) : null}
              </BoxBody>
            </TintBox>
          ) : null}
          {d.on || d.months.length || d.requests.length ? (
            <TintBox
              heading="h2"
              tone="mauve"
              title={t("my.record")}
              description={t("my.recordHint")}
            >
              {d.requests.length ? (
                <OpenRows>
                  {d.requests.map((r) =>
                    r.answered_at ? (
                      <OpenRow
                        key={r.id}
                        title={t("my.asked", { date: formatDate(r.asked_on) })}
                        meta={`${monthName(r.from)} – ${monthName(r.to)}`}
                        word={t("my.ready")}
                      >
                        {r.record?.length ? (
                          <ul className="flex flex-col gap-2">
                            {r.record.map((l) => (
                              <li key={`${l.month}-${l.place}`}>
                                {t("my.recordLine", {
                                  month: monthName(l.month),
                                  place: l.place,
                                  total: formatPence(l.total_pence),
                                  own: formatPence(l.own_pence),
                                })}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p>{t("my.recordEmpty")}</p>
                        )}
                      </OpenRow>
                    ) : (
                      <ActionRow
                        key={r.id}
                        title={t("my.asked", { date: formatDate(r.asked_on) })}
                        meta={t("my.dueBy", { date: formatDate(r.due_on) })}
                      />
                    ),
                  )}
                </OpenRows>
              ) : null}
              <BoxBody>
                {d.ask_from ? (
                  <p>{t("my.next", { date: formatDate(d.ask_from) })}</p>
                ) : !months.length ? (
                  <p>{t("my.notYet")}</p>
                ) : (
                  <ActionForm action={askTipRecord}>
                    <input type="hidden" name="orgSlug" value={slug} />
                    <div className="grid gap-4 md:grid-cols-2">
                      <Field id="record-from" label={t("firstMonth")}>
                        <Select name="from" defaultValue={months[Math.min(12, months.length - 1)]}>
                          {options}
                        </Select>
                      </Field>
                      <Field id="record-to" label={t("lastMonth")}>
                        <Select name="to" defaultValue={months[0]}>
                          {options}
                        </Select>
                      </Field>
                    </div>
                    <SubmitButton className="self-start max-md:w-full">{t("my.ask")}</SubmitButton>
                  </ActionForm>
                )}
              </BoxBody>
            </TintBox>
          ) : null}
        </>
      )}
    </div>
  );
}
