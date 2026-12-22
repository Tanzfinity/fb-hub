import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Label, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { displayName, listPeople } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { cn } from "@/lib/utils";
import { canChangeAudit } from "@/modules/audits/access";
import { approveAudit, cancelAudit } from "@/modules/audits/actions";
import { ACTION_STATUS_TONE, RUN_STATUS_TONE, groupBySection } from "@/modules/audits/constants";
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
  const { data: run } = await supabase
    .from("au_runs")
    .select("*")
    .eq("id", runId)
    .eq("organisation_id", ws.organisation.id)
    .maybeSingle();
  if (!run) notFound();

  const [
    { data: template },
    { data: version },
    { data: questions },
    { data: answerRows },
    { data: actions },
    { data: location },
    people,
  ] = await Promise.all([
    supabase
      .from("au_templates")
      .select("id, name, category")
      .eq("id", run.template_id)
      .maybeSingle(),
    supabase
      .from("au_template_versions")
      .select("version_no, pass_mark")
      .eq("id", run.version_id)
      .maybeSingle(),
    supabase
      .from("au_questions")
      .select("id, position, section, label, guidance, weight, critical, photo_on_fail")
      .eq("version_id", run.version_id)
      .order("position"),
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
    supabase
      .from("au_actions")
      .select("id, question_id, title, critical, assigned_to, due_on, status")
      .eq("run_id", run.id)
      .order("due_on"),
    supabase.from("locations").select("name").eq("id", run.location_id).maybeSingle(),
    listPeople(ws),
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
  const who = (id: string | null) => displayName(people, id) || t("someone");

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
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        <PageHeader
          back={{ href: base, label: t("title") }}
          eyebrow={location?.name}
          title={title}
          description={t("runner.intro", { mark: passMark })}
        />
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
        <details className="text-sm">
          <summary className="text-muted-foreground cursor-pointer">{t("cancelTitle")}</summary>
          <ActionForm action={cancelAudit} className="mt-3">
            <input type="hidden" name="orgSlug" value={slug} />
            <input type="hidden" name="runId" value={run.id} />
            <p className="text-muted-foreground">{t("cancelHint")}</p>
            <SubmitButton variant="destructive" size="sm" className="self-start">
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
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: base, label: t("title") }}
        eyebrow={[location?.name, version ? t("versionNo", { n: version.version_no }) : null]
          .filter(Boolean)
          .join(" · ")}
        title={title}
        description={t("byline", {
          name: who(run.started_by),
          time: formatDateTime(run.submitted_at ?? run.started_at),
        })}
        actions={run.status !== "in_progress" ? <PrintButton label={t("print")} /> : null}
      />
      {submitted ? <Alert tone="success">{t("submittedNotice")}</Alert> : null}

      <div className="flex flex-wrap gap-2">
        <Badge tone={RUN_STATUS_TONE[run.status]}>{t(`statuses.${run.status}`)}</Badge>
        <ScoreBadge pct={run.score_pct} passed={run.passed} criticalFailed={run.critical_failed} />
      </div>

      {run.status === "in_progress" ? (
        <Card>
          <CardContent className="flex flex-col gap-3 pt-6">
            <p>{t("inProgressBy", { name: who(run.started_by) })}</p>
            {manager ? (
              <ActionForm action={cancelAudit}>
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="runId" value={run.id} />
                <p className="text-muted-foreground text-sm">{t("cancelHint")}</p>
                <SubmitButton variant="destructive" size="sm" className="self-start">
                  {t("cancel")}
                </SubmitButton>
              </ActionForm>
            ) : holds ? (
              <p className="text-muted-foreground text-sm">{t("notYours.run")}</p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {run.score_pct !== null ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("resultTitle")}</CardTitle>
            <CardDescription>
              {t("resultLine", {
                score: Number(run.score_pct),
                mark: passMark,
                scored: run.points_scored ?? 0,
                possible: run.points_possible ?? 0,
              })}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {run.critical_failed ? <Alert tone="danger">{t("criticalFailedBody")}</Alert> : null}
            <table className="w-full text-sm">
              <caption className="sr-only">{t("sectionScores")}</caption>
              <thead>
                <tr className="text-muted-foreground text-left">
                  <th scope="col" className="py-1 font-medium">
                    {t("section")}
                  </th>
                  <th scope="col" className="py-1 text-right font-medium">
                    {t("score")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {sections.map((s) => (
                  <tr key={s.section}>
                    <th scope="row" className="py-2 text-left font-normal">
                      {s.section}
                    </th>
                    <td className="py-2 text-right tabular-nums">
                      {s.pct === null ? t("notApplicable") : t("scorePct", { pct: s.pct })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {run.summary ? (
              <div className="bg-surface-muted rounded-md p-3 text-sm">
                <p className="font-semibold">{t("runner.summary")}</p>
                <p className="mt-1 whitespace-pre-wrap">{run.summary}</p>
              </div>
            ) : null}
            {run.approved_at ? (
              <p className="text-sm">
                {t("approvedBy", {
                  name: who(run.approved_by),
                  time: formatDateTime(run.approved_at),
                })}
                {run.approval_note ? ` — ${run.approval_note}` : ""}
              </p>
            ) : null}
            {run.cancelled_at ? (
              <p className="text-sm">
                {t("cancelledBy", {
                  name: who(run.cancelled_by),
                  time: formatDateTime(run.cancelled_at),
                })}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {canApprove ? (
        <Card className="print:hidden">
          <CardHeader>
            <CardTitle>{t("approveTitle")}</CardTitle>
            <CardDescription>{t("approveHint")}</CardDescription>
          </CardHeader>
          <CardContent>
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
          </CardContent>
        </Card>
      ) : run.status === "submitted" && holds ? (
        <p className="text-muted-foreground text-sm">
          {t(auditor ? "approveSomeoneElse" : "notYours.approve")}
        </p>
      ) : null}

      {(actions ?? []).length ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("actionsTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <ul className="divide-border divide-y">
              {(actions ?? []).map((a) => (
                <li key={a.id}>
                  <Link
                    href={`${base}/actions/${a.id}`}
                    className="hover:bg-surface-muted flex flex-col gap-1 px-4 py-3 sm:px-6"
                  >
                    <span className="font-semibold">{a.title}</span>
                    <span className="flex flex-wrap items-center gap-1.5 text-xs">
                      <Badge tone={ACTION_STATUS_TONE[a.status]}>
                        {t(`actionStatuses.${a.status}`)}
                      </Badge>
                      {a.critical ? <Badge tone="danger">{t("critical")}</Badge> : null}
                      <span className="text-muted-foreground">
                        {who(a.assigned_to)} · {t("dueOn", { date: formatDate(a.due_on) })}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("answersTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {sections.map((g) => (
            <section key={g.section} className="flex flex-col gap-2">
              <h3 className="font-semibold">{g.section}</h3>
              <ol className="divide-border flex flex-col divide-y">
                {g.items.map((q) => {
                  const a = latest.get(q.id);
                  const url = a?.photo_path ? photoUrl.get(a.photo_path) : null;
                  const action = actionFor.get(q.id);
                  return (
                    <li key={q.id} className="flex break-inside-avoid flex-col gap-1 py-2 text-sm">
                      <div className="flex items-start justify-between gap-3">
                        <span>
                          {q.label}
                          {q.critical ? (
                            <Badge tone="danger" className="ml-2">
                              {t("critical")}
                            </Badge>
                          ) : null}
                        </span>
                        {a ? (
                          <Badge
                            tone={
                              a.result === "pass"
                                ? "success"
                                : a.result === "fail"
                                  ? "danger"
                                  : "neutral"
                            }
                          >
                            {t(`results.${a.result}`)}
                          </Badge>
                        ) : (
                          <Badge>{t("notAnswered")}</Badge>
                        )}
                      </div>
                      {a?.note ? (
                        <p className={cn("text-muted-foreground whitespace-pre-wrap")}>{a.note}</p>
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
                          className="text-primary self-start text-xs underline print:no-underline"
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
        </CardContent>
      </Card>
      <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
    </div>
  );
}
