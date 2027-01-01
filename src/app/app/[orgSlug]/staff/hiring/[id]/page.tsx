import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { PageHeader } from "@/components/app-shell/page-header";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Alert, Badge } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ActionRow, BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { formatDate, formatDateTime } from "@/core/time";
import { assertLoaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import {
  DeleteApplicant,
  HireForm,
  HoldForm,
  InterviewForm,
  MoveForms,
  NoForm,
  NoteForm,
  OfferForm,
  OpenFile,
  ScoreForm,
  TakeBackOffer,
  WorksHereForm,
} from "@/modules/hr/hiring/components/applicant-forms";
import { ApprovedPayText } from "@/modules/hr/hiring/components/offer-pay";
import { ScoreTable } from "@/modules/hr/hiring/components/score-table";
import { getHiringWorkspace } from "@/modules/hr/hiring/frame";
import type { Applicant, HireChoices } from "@/modules/hr/hiring/shared";
import { twoStepOk } from "@/core/two-step";

/** The same words for every applicant: the browser keeps page titles in its history. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.hiring");
  return { title: t("person.title") };
}

/** One applicant: what they sent, the interviews and scores, the offer, and the decision a person makes. */
export default async function ApplicantPage({
  params,
}: PageProps<"/app/[orgSlug]/staff/hiring/[id]">) {
  const { orgSlug, id } = await params;
  const ws = await getHiringWorkspace(orgSlug, "applicant");
  const t = await getTranslations("hr.hiring");
  const slug = ws.organisation.slug;
  const list = `/app/${slug}/staff/hiring`;
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        <PageHeader back={{ href: list, label: t("title") }} title={t("title")} />
        <MfaRequired next={list} />
      </div>
    );
  if (!z.uuid().safeParse(id).success) notFound();
  const supabase = await createClient();
  const [person, choice] = await Promise.all([
    supabase.rpc("hr_applicant", { p_id: id }),
    supabase.rpc("hr_hire_choices", { p_id: id }),
  ]);
  // P0002: not there, or not for this person. Anything else is a failed read and is said.
  if (person.error && person.error.code !== "P0002") assertLoaded({ error: person.error });
  if (!person.data) notFound();
  if (choice.error) assertLoaded({ error: choice.error });
  const a = person.data as unknown as Applicant;
  const c = choice.data as unknown as HireChoices;
  const at = { orgSlug: slug, applicantId: a.id, seen: a.version };
  const deciding = ["new", "shortlist", "interview", "offer"].includes(a.stage);
  const moving = ["new", "shortlist", "interview"].includes(a.stage);
  const held = a.offer?.state === "waiting" || a.offer?.state === "refused";
  const sentBack = a.steps.find((s) => s.kind === "offer_refused");
  const interviews = a.interviews.filter((i) => !i.cancelled);
  const name = (n: string | null) => n ?? t("person.somebody");
  const pay = (p: { pay_pence: number; pay_per: "hour" | "year" }) =>
    t(`pay.${p.pay_per}`, { pay: formatPence(p.pay_pence) });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `${list}?vacancy=${a.vacancy_id}`, label: t("title") }}
        title={a.name}
        eyebrow={[
          a.job,
          a.department ? `${a.department}, ${a.location}` : a.location,
          t(`stages.${a.stage}`),
        ].join(" · ")}
      />
      {a.hold ? (
        <Alert tone="info" live={false}>
          {t("keep.held", { reason: a.hold })}
        </Alert>
      ) : null}
      {a.maybe.length ? (
        <TintBox heading="h2" tone="peach" title={t("maybe.title")} description={t("maybe.hint")}>
          <div className="divide-border border-border divide-y border-t">
            {a.maybe.map((m) => (
              <ActionRow key={m.id} title={m.name}>
                <WorksHereForm at={at} person={m} />
              </ActionRow>
            ))}
          </div>
        </TintBox>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-6">
          <TintBox heading="h2" tone="mauve" title={t("person.about")}>
            <FactRows
              phoneFit
              facts={[
                a.email ? { label: t("add.email"), value: a.email } : null,
                a.phone ? { label: t("add.phone"), value: a.phone } : null,
                {
                  label: t("add.source"),
                  value: [t(`sources.${a.source}`), a.source_name].filter(Boolean).join(", "),
                },
                { label: t("person.appliedOn"), value: formatDate(a.applied_on) },
                a.works_here ? { label: t("maybe.works"), value: a.works_here.name } : null,
                a.reason ? { label: t("person.noReason"), value: a.reason } : null,
              ]}
            />
          </TintBox>
          {a.applications.map((p) => (
            <TintBox
              key={p.id}
              heading="h2"
              tone="cream"
              title={t(p.by_hand ? "person.byHand" : "person.sent")}
              count={formatDate(p.sent_at)}
            >
              {p.by_hand ? null : (
                <>
                  <FactRows
                    phoneFit
                    facts={[
                      p.name !== a.name ? { label: t("add.name"), value: p.name } : null,
                      p.email && p.email !== a.email
                        ? { label: t("add.email"), value: p.email }
                        : null,
                      p.phone && p.phone !== a.phone
                        ? { label: t("add.phone"), value: p.phone }
                        : null,
                      p.right_to_work === null
                        ? null
                        : {
                            label: t("person.rightToWork"),
                            value: t(p.right_to_work ? "person.saysYes" : "person.saysNo"),
                          },
                      p.start_on
                        ? { label: t("person.canStart"), value: formatDate(p.start_on) }
                        : null,
                      p.withdrew_on
                        ? { label: t("person.withdrewOn"), value: formatDate(p.withdrew_on) }
                        : null,
                    ]}
                  />
                  <BoxBody>
                    <p className="text-muted-foreground text-sm">{t("person.rightToWorkHint")}</p>
                    {p.answers.map((x, i) => (
                      <div key={i}>
                        <p className="font-semibold break-words">{x.q}</p>
                        <p className="break-words whitespace-pre-line">
                          {x.a || t("person.noAnswer")}
                        </p>
                      </div>
                    ))}
                    {p.file ? <OpenFile orgSlug={slug} id={p.id} /> : null}
                  </BoxBody>
                </>
              )}
            </TintBox>
          ))}
          <TintBox heading="h2" tone="cream" title={t("person.notes")}>
            <div className="divide-border border-border divide-y border-t">
              {a.steps.map((s) => (
                <div key={s.id} className="px-5 py-2.5">
                  <p className="break-words whitespace-pre-line">
                    {s.kind === "note"
                      ? s.body
                      : s.kind === "moved"
                        ? t("steps.moved", { stage: t(`stages.${s.stage}`) })
                        : t(`steps.${s.kind}`) +
                          (s.kind.startsWith("offer_") && s.body ? `: ${s.body}` : "")}
                  </p>
                  <p className="text-muted-foreground text-sm">
                    {s.by ? `${s.by}, ` : ""}
                    {formatDateTime(s.at)}
                  </p>
                </div>
              ))}
            </div>
            <BoxBody>
              <NoteForm at={at} />
            </BoxBody>
          </TintBox>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          {a.stage === "offer" || a.stage === "hired" ? (
            <TintBox heading="h2" tone="peach" title={t("offer.title")}>
              {a.offer ? (
                <FactRows
                  phoneFit
                  facts={[
                    { label: t("offer.made"), value: formatDate(a.offer.on) },
                    { label: t("offer.pay"), value: pay(a.offer) },
                    a.approved_pay || a.offer.state
                      ? {
                          label: t("offer.approvedPay"),
                          value: (
                            <ApprovedPayText
                              approved={a.approved_pay ?? null}
                              hours={a.offer.hours}
                              per={a.offer.pay_per}
                            />
                          ),
                        }
                      : null,
                    { label: t("offer.starts"), value: formatDate(a.offer.starts_on) },
                    a.joined_on
                      ? { label: t("hire.joined"), value: formatDate(a.joined_on) }
                      : null,
                    c.invited_until
                      ? { label: t("hire.linkUntil"), value: formatDate(c.invited_until) }
                      : null,
                  ]}
                />
              ) : null}
              {c.starter ? (
                <FactRows
                  phoneFit
                  facts={[
                    {
                      label: t("starter.details"),
                      value: t(c.starter.details ? "starter.done" : "starter.toDo"),
                    },
                    {
                      label: t("starter.check"),
                      value: t(
                        c.starter.checked
                          ? "starter.done"
                          : c.starter.papers
                            ? "starter.toCheck"
                            : "starter.toDo",
                      ),
                      alert: !c.starter.checked,
                    },
                    {
                      label: t("starter.contract"),
                      value: t(`starter.contracts.${c.starter.contract ?? "none"}`),
                    },
                  ]}
                />
              ) : null}
              <BoxBody>
                {a.stage === "offer" ? (
                  <>
                    {held ? (
                      <Alert tone="warning" live={false}>
                        {a.offer?.state === "refused"
                          ? t("offer.refused", { note: sentBack?.body ?? "" })
                          : `${t("offer.waiting")} ${a.offer?.who ? t("offer.who", { names: a.offer.who }) : t("offer.nobody")}`}
                      </Alert>
                    ) : (
                      <p>{t("hire.before")}</p>
                    )}
                    {held ? null : c.can_invite || a.works_here ? (
                      <HireForm
                        at={at}
                        email={a.email}
                        roles={c.roles}
                        inside={a.works_here?.name}
                      />
                    ) : (
                      <p className="font-semibold">{t("hire.cannotInvite")}</p>
                    )}
                    <details>
                      <summary className="text-accent-text flex min-h-11 cursor-pointer items-center font-bold">
                        {t("offer.change")}
                      </summary>
                      <div className="flex flex-col gap-4 pt-3">
                        <OfferForm at={at} a={a} />
                        <TakeBackOffer at={at} />
                      </div>
                    </details>
                  </>
                ) : a.joined_on ? (
                  a.works_here ? (
                    <Link
                      href={`/app/${slug}/staff/${a.works_here.id}`}
                      className="text-accent-text inline-flex min-h-11 items-center self-start font-bold"
                    >
                      {t("hire.profile")}
                    </Link>
                  ) : null
                ) : (
                  <>
                    <p>{t("hire.waiting")}</p>
                    {c.can_invite ? (
                      <HireForm at={at} email={a.email} roles={c.roles} again />
                    ) : null}
                    <TakeBackOffer at={at} />
                  </>
                )}
              </BoxBody>
            </TintBox>
          ) : null}

          {deciding ? (
            <TintBox
              heading="h2"
              tone="peach"
              title={t("person.next")}
              description={t("person.decides")}
            >
              {moving ? (
                <BoxBody>
                  <MoveForms at={at} stage={a.stage} />
                </BoxBody>
              ) : null}
              <OpenRows>
                {moving ? (
                  <OpenRow title={t("offer.write")} meta={t("offer.hint")}>
                    <OfferForm at={at} a={a} />
                  </OpenRow>
                ) : null}
                <OpenRow title={t("person.no")} meta={t("person.noMeta")}>
                  <NoForm at={at} />
                </OpenRow>
              </OpenRows>
            </TintBox>
          ) : a.stage !== "hired" ? (
            <TintBox heading="h2" tone="peach" title={t("person.next")}>
              <BoxBody>
                <MoveForms at={at} stage={a.stage} />
              </BoxBody>
            </TintBox>
          ) : null}

          {interviews.map((i) => {
            const past = i.on_date <= a.today;
            const waiting = i.people.filter((p) => !p.given);
            return (
              <TintBox
                key={i.id}
                heading="h2"
                tone="mauve"
                title={t("interview.title")}
                count={`${formatDate(i.on_date)}, ${i.at_time}`}
                description={[i.place, i.people.map((p) => name(p.name)).join(", ")]
                  .filter(Boolean)
                  .join(" · ")}
              >
                <BoxBody>
                  <h3 className="flex flex-wrap items-center gap-2 font-bold">
                    {t("scores.title")}
                    {waiting.length && past ? (
                      <Badge tone="warning">{t("scores.waiting", { count: waiting.length })}</Badge>
                    ) : null}
                  </h3>
                  {i.mine && !i.given ? (
                    past && deciding ? (
                      <ScoreForm orgSlug={slug} interviewId={i.id} questions={a.questions} />
                    ) : past ? null : (
                      <p>{t("scores.later")}</p>
                    )
                  ) : null}
                  <ScoreTable interview={i} />
                  {!i.open ? (
                    <p className="text-muted-foreground text-sm">
                      {t(i.mine ? "scores.afterYours" : "scores.afterAll")}
                    </p>
                  ) : null}
                  <p className="text-muted-foreground text-sm">{t("scores.nothingAdded")}</p>
                </BoxBody>
                {deciding && !i.people.some((p) => p.given) ? (
                  <OpenRows>
                    <OpenRow title={t("interview.change")}>
                      <InterviewForm at={at} people={a.people} interview={i} today={a.today} />
                    </OpenRow>
                  </OpenRows>
                ) : null}
              </TintBox>
            );
          })}
          {deciding ? (
            <TintBox heading="h2" tone="cream" title={t("interview.another")}>
              <OpenRows>
                <OpenRow title={t("interview.plan")} meta={t("interview.planHint")}>
                  <InterviewForm at={at} people={a.people} today={a.today} />
                </OpenRow>
              </OpenRows>
            </TintBox>
          ) : null}

          <TintBox heading="h2" tone="cream" title={t("keep.title")}>
            <BoxBody>
              <p>
                {a.stage === "hired"
                  ? t("keep.hired", { date: formatDate(a.delete_on) })
                  : a.keep_until
                    ? t("keep.asked", { date: formatDate(a.delete_on) })
                    : a.decided_on
                      ? t("keep.on", { date: formatDate(a.delete_on) })
                      : t("keep.undecided", { date: formatDate(a.delete_on) })}
              </p>
              {a.hold ? null : <DeleteApplicant at={at} />}
            </BoxBody>
            {a.can_hr ? (
              <OpenRows>
                <OpenRow title={t(a.hold ? "keep.release" : "keep.hold")} meta={t("keep.holdHint")}>
                  <HoldForm at={at} held={!!a.hold} />
                </OpenRow>
              </OpenRows>
            ) : null}
          </TintBox>
        </div>
      </div>
    </div>
  );
}
