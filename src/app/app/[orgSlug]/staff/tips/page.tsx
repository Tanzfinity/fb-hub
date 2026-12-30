import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { ActionRow, BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { listTeam } from "@/core/people";
import { byName } from "@/core/people-search";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { addDays, formatDate, londonToday } from "@/core/time";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import {
  answerTipRequest,
  saveTipPoints,
  saveTipPolicy,
  startTips,
  writeTipRequest,
} from "@/modules/hr/tip-actions";
import { lastMonths, monthName, tipState, type TipsPage } from "@/modules/hr/tips";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.tips");
  return { title: t("title") };
}

const TONE = {
  open: "warning",
  ready: "info",
  file: "success",
  other: "warning",
  part: "warning",
  paid: "success",
  late: "danger",
} as const;

/** Tips month by month: sharing, the policy, points of a position, and requests for the record. */
export default async function StaffTipsPage({ params }: PageProps<"/app/[orgSlug]/staff/tips">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  requireModule(ws, "hr_pay");
  if (!can(ws, "pay.manage")) notFound();
  const t = await getTranslations("hr.tips");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}`;
  const self = `${base}/staff/tips`;
  const header = <PageHeader title={t("title")} description={t("description")} />;
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        {header}
        <MfaRequired next={self} />
      </div>
    );
  const supabase = await createClient();
  const [res, docs, team] = await Promise.all([
    supabase.rpc("pay_tips", { p_org: ws.organisation.id }),
    ws.enabledModules.has("sop_library")
      ? loaded(
          supabase
            .from("sop_documents")
            .select("id, title")
            .eq("organisation_id", ws.organisation.id)
            .is("archived_at", null)
            .order("title")
            .limit(500),
        )
      : null,
    listTeam(ws),
  ]);
  if (res.error)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Alert tone="danger">{t("failed")}</Alert>
      </div>
    );
  const d = res.data as unknown as TipsPage;
  const today = londonToday();
  const chosen = d.tips_by === "tronc" || (d.tips_by === "we" && !!d.tips_way);
  const months = lastMonths(today, 36);
  // Colleagues, and whoever had a share before they left.
  const people = [
    ...new Map(
      [
        ...team.filter((p) => p.inHrReach).map((p) => ({ id: p.membershipId, name: p.name })),
        ...d.sharers.map((p) => ({ id: p.membership_id, name: p.name })),
      ].map((p) => [p.id, p]),
    ).values(),
  ].sort(byName);
  const org = <input type="hidden" name="orgSlug" value={slug} />;
  const monthOptions = months.map((m) => (
    <option key={m} value={m}>
      {monthName(m)}
    </option>
  ));
  // Sums of the daily close for months that nobody has started yet.
  const closes = d.closes.filter(
    (c) => !d.periods.some((p) => p.location_id === c.location_id && p.month === c.month),
  );
  const place = (id: string) => d.places.find((p) => p.id === id)?.name;

  return (
    <div className="flex flex-col gap-6">
      {header}
      {chosen ? null : (
        <Alert tone="info" live={false}>
          {t("notChosen")}{" "}
          {d.can_edit_rules && can(ws, "hr.view") ? (
            <Link
              href={`${base}/staff/hr-setup#pay`}
              className="font-semibold underline underline-offset-4"
            >
              {t("setup")}
            </Link>
          ) : (
            t("setupWho")
          )}
        </Alert>
      )}
      <ListRows title={t("months")} count={d.periods.length}>
        {d.periods.length ? (
          d.periods.map((p) => {
            const state = tipState(p, today);
            return (
              <ListRow
                key={p.id}
                href={`${self}/${p.id}`}
                linkProps={{ prefetch: false }}
                fullTitle
                phoneFit
                title={`${p.part > 1 ? t("part", { month: monthName(p.month), n: p.part }) : monthName(p.month)}, ${p.place}`}
                meta={[
                  p.people ? t("people", { n: p.people }) : "",
                  state === "file" || state === "paid"
                    ? ""
                    : t("payBy", { date: formatDate(p.pay_by) }),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                trailing={<span className="font-bold">{formatPence(p.pence)}</span>}
                status={{ label: t(`states.${state}`), tone: TONE[state] }}
              />
            );
          })
        ) : (
          <EmptyState title={t("none")} />
        )}
      </ListRows>
      {chosen && d.places.length ? (
        <TintBox heading="h2" tone="mauve" title={t("start")}>
          <BoxBody>
            {closes.map((c) =>
              place(c.location_id) ? (
                <p key={`${c.location_id}-${c.month}`}>
                  {t("closes", {
                    amount: formatPence(c.pence),
                    place: place(c.location_id)!,
                    month: monthName(c.month),
                  })}
                </p>
              ) : null,
            )}
            <ActionForm action={startTips} className="md:max-w-3xl">
              {org}
              <div className="grid gap-4 md:grid-cols-3">
                <Field id="start-place" label={t("property")}>
                  <Select name="location" required defaultValue={d.places[0]?.id}>
                    {d.places.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="start-month" label={t("month")}>
                  <Select name="month" required defaultValue={months[1]}>
                    {monthOptions}
                  </Select>
                </Field>
                <Field id="start-amount" label={t("total")}>
                  <Input name="amount" inputMode="decimal" required maxLength={15} />
                </Field>
              </div>
              <p className="text-muted-foreground text-sm">{t("totalHint")}</p>
              <SubmitButton className="self-start max-md:w-full">{t("begin")}</SubmitButton>
            </ActionForm>
          </BoxBody>
        </TintBox>
      ) : null}
      {chosen ? (
        <TintBox
          heading="h2"
          tone="cream"
          title={t("rules")}
          action={
            d.can_edit_rules && can(ws, "hr.view") ? (
              <Button asChild variant="secondary" size="sm">
                <Link href={`${base}/staff/hr-setup#pay`}>{t("change")}</Link>
              </Button>
            ) : null
          }
        >
          <BoxBody>
            <p>
              {d.tips_by === "we"
                ? t("rulesWe", { way: t(`ways.${d.tips_way ?? "hours"}`) })
                : t("rulesTronc")}
            </p>
          </BoxBody>
          {d.tips_by === "we" && d.positions.length ? (
            <OpenRows>
              <OpenRow
                title={t("pointsTitle")}
                meta={d.tips_way === "points" ? t("pointsHint") : t("pointsHintOther")}
              >
                <ActionForm action={saveTipPoints}>
                  {org}
                  <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
                    {d.positions.map((p) => (
                      <Field key={p.id} id={`points-${p.id}`} label={p.name}>
                        <Input
                          name={`points_${p.id}`}
                          type="number"
                          min={0}
                          max={100}
                          required
                          defaultValue={p.points}
                          disabled={!d.can_edit_rules}
                        />
                      </Field>
                    ))}
                  </div>
                  {d.can_edit_rules ? (
                    <SubmitButton className="self-start max-md:w-full">
                      {t("savePoints")}
                    </SubmitButton>
                  ) : null}
                </ActionForm>
              </OpenRow>
            </OpenRows>
          ) : null}
        </TintBox>
      ) : null}
      <TintBox
        heading="h2"
        tone="peach"
        title={t("policy")}
        description={t("policyHint")}
        count={d.policy && d.policy.review_by < today ? t("reviewLate") : undefined}
      >
        {d.policy ? (
          <>
            <FactRows
              phoneFit
              facts={[
                { label: t("policyName"), value: d.policy.title },
                { label: t("startsOn"), value: formatDate(d.policy.starts_on) },
                {
                  label: t("consultedFrom"),
                  value: `${formatDate(d.policy.consulted_from)} ${t("consultedTo")} ${formatDate(d.policy.consulted_to)}`,
                },
                {
                  label: t("reviewBy"),
                  value: formatDate(d.policy.review_by),
                  alert: d.policy.review_by < today,
                },
              ]}
            />
            <BoxBody>
              <p className="break-words whitespace-pre-line">{d.policy.summary}</p>
              {d.policy.document_id && ws.enabledModules.has("sop_library") ? (
                <Link
                  href={`${base}/sops/${d.policy.document_id}`}
                  className="text-accent-text inline-flex min-h-11 items-center self-start font-semibold hover:underline"
                >
                  {t("readPolicy")}
                </Link>
              ) : null}
            </BoxBody>
          </>
        ) : (
          <EmptyState title={t("policyNone")} />
        )}
        {d.can_edit_rules ? (
          <OpenRows>
            <OpenRow title={t("newPolicy")}>
              <ActionForm action={saveTipPolicy} className="md:max-w-3xl">
                {org}
                <div className="grid gap-4 md:grid-cols-2">
                  <Field id="policy-title" label={t("policyName")}>
                    <Input name="title" required minLength={2} maxLength={160} />
                  </Field>
                  <Field id="policy-doc" label={t("policyDocument")}>
                    <Select name="document" defaultValue="">
                      <option value="">{t("policyNoDocument")}</option>
                      {(docs?.data ?? []).map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.title}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field id="policy-from" label={t("consultedFrom")}>
                    <Input type="date" name="consultedFrom" required max={today} />
                  </Field>
                  <Field id="policy-to" label={t("consultedUntil")}>
                    <Input type="date" name="consultedTo" required max={today} />
                  </Field>
                  <Field id="policy-start" label={t("startsOn")}>
                    <Input type="date" name="startsOn" required defaultValue={today} />
                  </Field>
                  <Field id="policy-review" label={t("reviewBy")}>
                    <Input
                      type="date"
                      name="reviewBy"
                      required
                      defaultValue={addDays(today, 1095)}
                    />
                  </Field>
                </div>
                <Field id="policy-summary" label={t("summary")}>
                  <Textarea name="summary" required minLength={10} maxLength={3000} rows={4} />
                </Field>
                <SubmitButton className="self-start max-md:w-full">{t("savePolicy")}</SubmitButton>
              </ActionForm>
            </OpenRow>
          </OpenRows>
        ) : null}
      </TintBox>
      <TintBox
        heading="h2"
        tone="mauve"
        title={t("requests")}
        count={d.requests.filter((r) => !r.answered_at).length}
        description={t("requestsHint")}
      >
        {d.requests.length ? (
          <div className="divide-border border-border divide-y border-t">
            {d.requests.map((r) => (
              <ActionRow
                key={r.id}
                phoneFit
                title={r.name}
                meta={t("asked", {
                  date: formatDate(r.asked_on),
                  from: monthName(r.from),
                  to: monthName(r.to),
                })}
                word={
                  r.answered_at
                    ? t("given", { date: formatDate(r.answered_at) })
                    : t("due", { date: formatDate(r.due_on) })
                }
                alert={!r.answered_at && r.due_on < today}
              >
                {r.answered_at ? (
                  <Button asChild variant="secondary" size="sm">
                    <Link href={`${self}/record/${r.id}`} prefetch={false}>
                      <span>
                        {t("openRecord")}
                        <span className="sr-only">, {r.name}</span>
                      </span>
                    </Link>
                  </Button>
                ) : (
                  <ActionForm action={answerTipRequest}>
                    {org}
                    <input type="hidden" name="id" value={r.id} />
                    <SubmitButton size="md">
                      <span>
                        {t("give")}
                        <span className="sr-only">, {r.name}</span>
                      </span>
                    </SubmitButton>
                  </ActionForm>
                )}
              </ActionRow>
            ))}
          </div>
        ) : (
          <EmptyState title={t("requestsNone")} />
        )}
        <OpenRows>
          <OpenRow title={t("write")} meta={t("writeHint")}>
            <ActionForm action={writeTipRequest} className="md:max-w-3xl">
              {org}
              <div className="grid gap-4 md:grid-cols-2">
                <Field id="request-person" label={t("person")}>
                  <Select name="membershipId" required defaultValue="">
                    <option value="">{t("choose")}</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="request-asked" label={t("askedOn")}>
                  <Input type="date" name="askedOn" required defaultValue={today} max={today} />
                </Field>
                <Field id="request-from" label={t("firstMonth")}>
                  <Select name="from" defaultValue={months[12]}>
                    {monthOptions.slice(1)}
                  </Select>
                </Field>
                <Field id="request-to" label={t("lastMonth")}>
                  <Select name="to" defaultValue={months[1]}>
                    {monthOptions.slice(1)}
                  </Select>
                </Field>
              </div>
              <SubmitButton className="self-start max-md:w-full">{t("writeButton")}</SubmitButton>
            </ActionForm>
          </OpenRow>
        </OpenRows>
      </TintBox>
      <p className="text-muted-foreground text-sm">{t("footer")}</p>
    </div>
  );
}
