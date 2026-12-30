import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { ActionRow, BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { listTeam } from "@/core/people";
import { byName } from "@/core/people-search";
import { requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { getHrWorkspace } from "@/modules/hr/access";
import { saveBenefit, setBenefitMember } from "@/modules/hr/benefit-actions";
import {
  BENEFIT_KINDS,
  MEMBER_STATES,
  type Benefit,
  type BenefitKind,
  type BenefitMember,
  type BenefitsPage,
} from "@/modules/hr/benefits";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.benefits");
  return { title: t("title") };
}

const NOTE: Partial<Record<BenefitKind, "healthNote" | "pensionNote" | "sharesNote">> = {
  health: "healthNote",
  life: "healthNote",
  pension: "pensionNote",
  shares: "sharesNote",
};

/** What the business offers, and who joined. A record only: no advice, nothing about health. */
export default async function StaffBenefitsPage({
  params,
}: PageProps<"/app/[orgSlug]/staff/benefits">) {
  const { orgSlug } = await params;
  const ws = await getHrWorkspace(orgSlug);
  requireModule(ws, "staff");
  if (!ws.enabledModules.has("hr_pay")) notFound();
  const t = await getTranslations("hr.benefits");
  const slug = ws.organisation.slug;
  const header = <PageHeader title={t("title")} description={t("description")} />;
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        {header}
        <MfaRequired next={`/app/${slug}/staff/benefits`} />
      </div>
    );
  const supabase = await createClient();
  const [{ data, error }, team] = await Promise.all([
    supabase.rpc("hr_benefits", { p_org: ws.organisation.id }),
    listTeam(ws),
  ]);
  if (error)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Alert tone="danger">{t("failed")}</Alert>
      </div>
    );
  const d = data as unknown as BenefitsPage;
  const today = londonToday();
  const people = team.filter((p) => p.inHrReach && p.membershipId !== ws.membershipId).sort(byName);
  const org = <input type="hidden" name="orgSlug" value={slug} />;

  const benefitForm = (b: Benefit | null) => {
    const id = b?.id ?? "new";
    return (
      <ActionForm action={saveBenefit} className="md:max-w-3xl">
        {org}
        <input type="hidden" name="id" value={b?.id ?? ""} />
        <input type="hidden" name="seen" value={b?.updated_at ?? ""} />
        <div className="grid gap-4 md:grid-cols-2">
          <Field id={`${id}-kind`} label={t("kind")}>
            <Select name="kind" defaultValue={b?.kind ?? "pension"}>
              {BENEFIT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`kinds.${k}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field id={`${id}-name`} label={t("name")}>
            <Input name="name" required minLength={2} maxLength={120} defaultValue={b?.name} />
          </Field>
          <Field id={`${id}-provider`} label={t("provider")}>
            <Input name="provider" maxLength={120} defaultValue={b?.provider ?? ""} />
          </Field>
          <Field id={`${id}-who`} label={t("whoFor")}>
            <Input name="who_for" maxLength={200} defaultValue={b?.who_for ?? ""} />
          </Field>
          <Field id={`${id}-link`} label={t("link")} hint={t("linkHint")}>
            <Input name="link" type="url" maxLength={300} defaultValue={b?.link ?? ""} />
          </Field>
        </div>
        <Field id={`${id}-about`} label={t("about")}>
          <Textarea name="about" rows={3} maxLength={1000} defaultValue={b?.about ?? ""} />
        </Field>
        {b ? (
          <CheckboxTile
            name="ended"
            value="on"
            label={t("ended")}
            defaultChecked={b.ended}
            className="self-start max-md:w-full"
          />
        ) : null}
        <SubmitButton className="self-start max-md:w-full">{t("save")}</SubmitButton>
      </ActionForm>
    );
  };
  const memberMeta = (b: Benefit, m: BenefitMember) =>
    [
      t("since", { state: t(`states.${m.state}`), date: formatDate(m.on_date) }),
      m.joined_on && m.state !== "joined" ? t("joinedOn", { date: formatDate(m.joined_on) }) : "",
      m.shares ? t("sharesN", { n: m.shares }) : "",
      m.amount_pence
        ? t(m.amount_every === "year" ? "perYear" : "perMonth", {
            amount: formatPence(m.amount_pence),
          })
        : "",
      m.note ?? "",
    ]
      .filter(Boolean)
      .join(" · ");

  return (
    <div className="flex flex-col gap-6">
      {header}
      {d.can_edit ? null : (
        <Alert tone="info" live={false}>
          {t("readOnly")}
        </Alert>
      )}
      <TintBox heading="h2" tone="peach" title={t("list")} count={d.benefits.length}>
        {d.benefits.length ? (
          <OpenRows>
            {d.benefits.map((b) => {
              const note = NOTE[b.kind];
              return (
                <OpenRow
                  key={b.id}
                  phoneFit
                  title={b.name}
                  meta={[t(`kinds.${b.kind}`), b.provider ?? "", b.who_for ?? ""]
                    .filter(Boolean)
                    .join(" · ")}
                  word={
                    b.ended
                      ? t("endedWord")
                      : t("joinedCount", {
                          n: b.members.filter((m) => m.state === "joined").length,
                        })
                  }
                >
                  <div className="flex flex-col gap-6">
                    {b.about ? <p className="break-words whitespace-pre-line">{b.about}</p> : null}
                    {note ? (
                      <Alert tone="info" live={false}>
                        {t(note)}
                      </Alert>
                    ) : null}
                    <section className="flex flex-col gap-2">
                      <h3 className="font-semibold">{t("people")}</h3>
                      {b.members.length ? (
                        <div className="divide-border border-border -mx-5 divide-y border-y">
                          {b.members.map((m) => (
                            <ActionRow
                              key={m.membership_id}
                              title={m.name}
                              meta={memberMeta(b, m)}
                            />
                          ))}
                        </div>
                      ) : (
                        <p className="text-muted-foreground">{t("peopleNone")}</p>
                      )}
                    </section>
                    <section className="flex flex-col gap-3">
                      <h3 className="font-semibold">{t("addPerson")}</h3>
                      <ActionForm action={setBenefitMember} className="md:max-w-3xl">
                        {org}
                        <input type="hidden" name="benefitId" value={b.id} />
                        <div className="grid gap-4 md:grid-cols-2">
                          <Field id={`${b.id}-person`} label={t("person")}>
                            <Select name="membershipId" required defaultValue="">
                              <option value="">{t("choose")}</option>
                              {people.map((p) => (
                                <option key={p.membershipId} value={p.membershipId}>
                                  {p.name}
                                </option>
                              ))}
                            </Select>
                          </Field>
                          <Field id={`${b.id}-state`} label={t("state")}>
                            <Select name="state" defaultValue="joined">
                              {MEMBER_STATES.map((s) => (
                                <option key={s} value={s}>
                                  {t(`states.${s}`)}
                                </option>
                              ))}
                            </Select>
                          </Field>
                          <Field id={`${b.id}-on`} label={t("on")}>
                            <Input type="date" name="on" required defaultValue={today} />
                          </Field>
                          {b.kind === "shares" ? (
                            <Field id={`${b.id}-shares`} label={t("shares")}>
                              <Input name="shares" inputMode="numeric" maxLength={9} />
                            </Field>
                          ) : null}
                          {d.can_see_amounts ? (
                            <>
                              <Field
                                id={`${b.id}-amount`}
                                label={t("amount")}
                                hint={t("amountHint")}
                              >
                                <Input name="amount" inputMode="decimal" maxLength={15} />
                              </Field>
                              <Field id={`${b.id}-every`} label={t("every")}>
                                <Select name="every" defaultValue="month">
                                  <option value="month">{t("month")}</option>
                                  <option value="year">{t("year")}</option>
                                </Select>
                              </Field>
                            </>
                          ) : null}
                          {b.kind === "health" || b.kind === "life" ? null : (
                            <Field id={`${b.id}-note`} label={t("note")}>
                              <Input name="note" maxLength={300} />
                            </Field>
                          )}
                        </div>
                        <SubmitButton variant="secondary" className="self-start max-md:w-full">
                          {t("savePerson")}
                        </SubmitButton>
                      </ActionForm>
                    </section>
                    {d.can_edit ? (
                      <section className="flex flex-col gap-3">
                        <h3 className="font-semibold">{t("change")}</h3>
                        {benefitForm(b)}
                      </section>
                    ) : null}
                  </div>
                </OpenRow>
              );
            })}
          </OpenRows>
        ) : (
          <EmptyState title={t("none")} />
        )}
      </TintBox>
      {d.can_edit ? (
        <TintBox heading="h2" tone="mauve" title={t("add")}>
          <BoxBody>{benefitForm(null)}</BoxBody>
        </TintBox>
      ) : null}
    </div>
  );
}
