import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import { Label, Textarea } from "@/components/ui/form-controls";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody, FACT_UNDER, FactRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { LoadProblem } from "@/components/load-problem";
import { loaded } from "@/lib/supabase/loaded";
import { cn } from "@/lib/utils";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { displayName, listPeople, listPeopleEver } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { canChangeAudit } from "@/modules/audits/access";
import { approveAudit, cancelAudit } from "@/modules/audits/actions";
import { groupBySection } from "@/modules/audits/constants";
import {
  AuditRunner,
  type RunnerAnswer,
  type RunnerQuestion,
} from "@/modules/audits/components/audit-runner";
import { PrintButton } from "@/modules/audits/components/print-button";
import { ScoreBadge } from "@/modules/audits/components/score-badge";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("audits");
  return { title: t("title") };
}

type Answer = {
  question_id: string;
  result: "pass" | "fail" | "na";
  note: string | null;
  photo_path: string | null;
  action_owner: string | null;
  action_due_on: string | null;
  answered_by: string | null;
  answered_at: string;
};

export default async function AuditRunPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/audits/runs/[runId]">) {
  const { orgSlug, runId } = await params;
  const { submitted } = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "audits");
  if (!uuidSchema.safeParse(runId).success) notFound();
  const t = await getTranslations("audits");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/audits`;

  const supabase = await createClient();
  const { data: run } = await loaded(
    supabase
      .from("au_runs")
      .select("*")
      .eq("id", runId)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle(),
  );
  if (!run) notFound();

  const [
    { data: template },
    { data: version },
    { data: questions },
    { data: answerRows },
    { data: actions },
    { data: location },
    people,
    everyone,
  ] = await Promise.all([
    loaded(
      supabase
        .from("au_templates")
        .select("id, name, category")
        .eq("id", run.template_id)
        .maybeSingle(),
    ),
    loaded(
      supabase
        .from("au_template_versions")
        .select("version_no, pass_mark")
        .eq("id", run.version_id)
        .maybeSingle(),
    ),
    loaded(
      supabase
        .from("au_questions")
        .select("id, position, section, label, guidance, weight, critical, photo_on_fail")
        .eq("version_id", run.version_id)
        .order("position"),
    ),
    loaded(
      fetchAll<Answer>((from, to) =>
        supabase
          .from("au_answers")
          .select(
            "question_id, result, note, photo_path, action_owner, action_due_on, answered_by, answered_at",
          )
          .eq("run_id", run.id)
          .order("answered_at", { ascending: false })
          .order("received_at", { ascending: false })
          .order("id")
          .range(from, to),
      ),
    ),
    loaded(
      supabase
        .from("au_actions")
        .select("id, question_id, title, critical, assigned_to, due_on, status")
        .eq("run_id", run.id)
        .order("due_on"),
    ),
    loaded(supabase.from("locations").select("name").eq("id", run.location_id).maybeSingle()),
    listPeople(ws),
    listPeopleEver(ws),
  ]);

  // The latest answer to each question counts.
  const latest = new Map<string, Answer>();
  for (const a of answerRows ?? []) if (!latest.has(a.question_id)) latest.set(a.question_id, a);
  const qs = questions ?? [];
  const passMark = run.pass_mark ?? version?.pass_mark ?? 0;
  const auditor = run.started_by === ws.user.id;
  const holds = can(ws, "audits.manage");
  const manager = canChangeAudit(ws, run.location_id, run.started_by);
  const title = template?.name ?? t("title");
  const who = (id: string | null) => displayName(everyone, id) || t("someone");

  if (run.status === "in_progress" && auditor) {
    const initial: Record<string, RunnerAnswer> = {};
    const paths = [...latest.values()].map((a) => a.photo_path).filter((p): p is string => !!p);
    const { data: signed } = paths.length
      ? await supabase.storage.from("audit-photos").createSignedUrls(paths, 600)
      : { data: [] };
    const url = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
    for (const [id, a] of latest) {
      initial[id] = {
        result: a.result,
        note: a.note,
        photoPath: a.photo_path,
        photoUrl: a.photo_path ? (url.get(a.photo_path) ?? null) : null,
        actionOwner: a.action_owner,
        actionDueOn: a.action_due_on,
      };
    }
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          back={{ href: base, label: t("title") }}
          title={title}
          description={[location?.name, t("runner.intro", { mark: passMark })]
            .filter(Boolean)
            .join(" · ")}
        />
        {paths.some((p) => !url.get(p)) ? <LoadProblem part="photo" /> : null}
        <AuditRunner
          orgSlug={slug}
          orgId={ws.organisation.id}
          userId={ws.user.id}
          runId={run.id}
          passMark={passMark}
          today={londonToday()}
          questions={qs as RunnerQuestion[]}
          initialAnswers={initial}
          people={people.map((p) => ({ userId: p.userId, name: p.name }))}
        />
        <details>
          <summary className="text-muted-foreground flex min-h-11 cursor-pointer items-center self-start">
            {t("cancelTitle")}
          </summary>
          <ActionForm action={cancelAudit} className="mt-3">
            <input type="hidden" name="orgSlug" value={slug} />
            <input type="hidden" name="runId" value={run.id} />
            <p className="text-muted-foreground">{t("cancelHint")}</p>
            <SubmitButton variant="destructive" className="self-start">
              {t("cancel")}
            </SubmitButton>
          </ActionForm>
        </details>
        <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
      </div>
    );
  }

  const photoPaths = [...latest.values()].map((a) => a.photo_path).filter((p): p is string => !!p);
  const { data: signed } = photoPaths.length
    ? await supabase.storage.from("audit-photos").createSignedUrls(photoPaths, 600)
    : { data: [] };
  const photoUrl = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
  const actionFor = new Map((actions ?? []).map((a) => [a.question_id, a]));

  const sections = groupBySection(qs).map((g) => {
    let possible = 0;
    let scored = 0;
    for (const q of g.items) {
      const a = latest.get(q.id);
      if (!a || a.result === "na") continue;
      possible += q.weight;
      if (a.result === "pass") scored += q.weight;
    }
    return { ...g, pct: possible ? Math.round((1000 * scored) / possible) / 10 : null };
  });
  const canApprove = run.status === "submitted" && manager && !auditor;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: base, label: t("title") }}
        title={title}
        eyebrow={[
          location?.name,
          version ? t("versionNo", { n: version.version_no }) : null,
          t("byline", {
            name: who(run.started_by),
            time: formatDateTime(run.submitted_at ?? run.started_at),
          }),
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={run.status !== "in_progress" ? <PrintButton label={t("print")} /> : null}
      />
      {submitted ? <Alert tone="success">{t("submittedNotice")}</Alert> : null}
      {photoPaths.some((p) => !photoUrl.get(p)) ? <LoadProblem part="photo" /> : null}

      <TintBox
        heading="h2"
        tone="peach"
        title={t("resultTitle")}
        count={t(`statuses.${run.status}`)}
        description={
          run.score_pct !== null
            ? t("resultLine", {
                score: Number(run.score_pct),
                mark: passMark,
                scored: run.points_scored ?? 0,
                possible: run.points_possible ?? 0,
              })
            : undefined
        }
      >
        {run.status === "in_progress" ? (
          <BoxBody>
            <p>{t("inProgressBy", { name: who(run.started_by) })}</p>
            {manager ? (
              <ActionForm action={cancelAudit}>
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="runId" value={run.id} />
                <p className="text-muted-foreground text-sm">{t("cancelHint")}</p>
                <SubmitButton variant="destructive" className="self-start">
                  {t("cancel")}
                </SubmitButton>
              </ActionForm>
            ) : holds ? (
              <p className="text-muted-foreground text-sm">{t("notYours.run")}</p>
            ) : null}
          </BoxBody>
        ) : null}
        {run.score_pct !== null && run.critical_failed ? (
          <BoxBody>
            <Alert tone="danger">{t("criticalFailedBody")}</Alert>
          </BoxBody>
        ) : null}
        {run.score_pct !== null ? (
          <FactRows
            phoneFit
            className={cn(FACT_UNDER, "md:[&>div>dt]:max-w-none")}
            facts={[
              {
                label: t("score"),
                value: (
                  <ScoreBadge
                    pct={run.score_pct}
                    passed={run.passed}
                    criticalFailed={run.critical_failed}
                  />
                ),
              },
              ...sections.map((s) => ({
                label: s.section,
                value: s.pct === null ? t("notApplicable") : t("scorePct", { pct: s.pct }),
              })),
            ]}
          />
        ) : null}
        {run.summary || run.approved_at || run.cancelled_at ? (
          <BoxBody>
            {run.summary ? (
              <div>
                <h3 className="font-semibold">{t("runner.summary")}</h3>
                <p className="break-words whitespace-pre-wrap">{run.summary}</p>
              </div>
            ) : null}
            {run.approved_at ? (
              <p className="break-words">
                {t("approvedBy", {
                  name: who(run.approved_by),
                  time: formatDateTime(run.approved_at),
                })}
                {run.approval_note ? ` — ${run.approval_note}` : ""}
              </p>
            ) : null}
            {run.cancelled_at ? (
              <p>
                {t("cancelledBy", {
                  name: who(run.cancelled_by),
                  time: formatDateTime(run.cancelled_at),
                })}
              </p>
            ) : null}
          </BoxBody>
        ) : null}
        {canApprove ? (
          <BoxBody className="print:hidden">
            <div>
              <h3 className="font-semibold">{t("approveTitle")}</h3>
              <p className="text-muted-foreground text-sm">{t("approveHint")}</p>
            </div>
            <ActionForm action={approveAudit}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="runId" value={run.id} />
              <div className="flex flex-col gap-2">
                <Label htmlFor="approve-note">
                  {t("approveNote")}
                  <span className="text-muted-foreground ml-1 font-normal">
                    ({t("runner.optional")})
                  </span>
                </Label>
                <Textarea id="approve-note" name="note" rows={2} maxLength={1000} />
              </div>
              <SubmitButton className="self-start">{t("approve")}</SubmitButton>
            </ActionForm>
          </BoxBody>
        ) : run.status === "submitted" && holds ? (
          <BoxBody>
            <p className="text-muted-foreground text-sm">
              {t(auditor ? "approveSomeoneElse" : "notYours.approve")}
            </p>
          </BoxBody>
        ) : null}
      </TintBox>

      {(actions ?? []).length ? (
        <ListRows title={t("actionsTitle")} tone="mauve" count={actions?.length}>
          {(actions ?? []).map((a) => (
            <ListRow
              phoneFit
              key={a.id}
              href={`${base}/actions/${a.id}`}
              fullTitle
              title={a.title}
              meta={[
                a.critical ? t("critical") : null,
                who(a.assigned_to),
                t("dueOn", { date: formatDate(a.due_on) }),
              ]
                .filter(Boolean)
                .join(" · ")}
              status={
                a.status === "open" && a.due_on < londonToday()
                  ? { label: t("overdue"), tone: "danger" }
                  : { label: t(`actionStatuses.${a.status}`), tone: "neutral" }
              }
            />
          ))}
        </ListRows>
      ) : null}

      <TintBox heading="h2" tone="cream" title={t("answersTitle")} count={qs.length}>
        {sections.map((g) => (
          <section key={g.section} className="border-border border-t">
            <h3 className="px-5 pt-4 pb-1 font-bold">{g.section}</h3>
            <ol className="divide-border flex flex-col divide-y">
              {g.items.map((q) => {
                const a = latest.get(q.id);
                const url = a?.photo_path ? photoUrl.get(a.photo_path) : null;
                const action = actionFor.get(q.id);
                return (
                  <li key={q.id} className="flex break-inside-avoid flex-col gap-1 px-5 py-2.5">
                    <div className="flex items-start justify-between gap-x-3 gap-y-0.5 max-md:flex-wrap">
                      <span className="min-w-0 break-words max-md:flex-1 max-md:basis-40">
                        {q.label}
                        {q.critical ? (
                          <span className="text-muted-foreground"> · {t("critical")}</span>
                        ) : null}
                      </span>
                      <span
                        className={
                          a?.result === "fail"
                            ? "shrink-0 font-bold text-(--danger-text) max-md:ml-auto"
                            : "shrink-0 font-bold max-md:ml-auto"
                        }
                      >
                        {a ? t(`results.${a.result}`) : t("notAnswered")}
                      </span>
                    </div>
                    {a?.note ? (
                      <p className="text-muted-foreground text-sm break-words whitespace-pre-wrap">
                        {a.note}
                      </p>
                    ) : null}
                    {url ? (
                      <a href={url} target="_blank" rel="noreferrer" className="self-start">
                        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
                        <img
                          src={url}
                          alt={t("runner.photoAlt", { label: q.label })}
                          className="border-border max-h-48 rounded-md border object-contain"
                        />
                      </a>
                    ) : null}
                    {action ? (
                      <Link
                        href={`${base}/actions/${action.id}`}
                        className="text-accent-text inline-flex min-h-11 items-center self-start text-sm font-semibold hover:underline sm:min-h-0"
                      >
                        {t("viewAction")}
                      </Link>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </TintBox>
      <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
    </div>
  );
}
