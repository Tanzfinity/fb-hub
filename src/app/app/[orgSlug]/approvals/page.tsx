import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import {
  BookOpenCheck,
  CheckCircle2,
  Inbox,
  MessagesSquare,
  TriangleAlert,
  UserCheck,
} from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { Label, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { canApprove, getApprovals } from "@/components/approvals/approvals";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { getWorkspace } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { transitionSop } from "@/modules/sops/actions";
import { acknowledgeHandover } from "@/modules/handovers/actions";
import { takeIssue } from "@/modules/incidents/actions";
import { SEVERITY_TONE } from "@/modules/incidents/constants";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("approvals");
  return { title: t("title") };
}

/** One inbox for everything waiting on this manager's decision. */
export default async function ApprovalsPage({ params }: PageProps<"/app/[orgSlug]/approvals">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  if (!canApprove(ws)) notFound();
  const t = await getTranslations("approvals");
  const ti = await getTranslations("incidents");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}`;

  const supabase = await createClient();
  const [a, people, { data: locations }] = await Promise.all([
    getApprovals(ws),
    listPeople(ws),
    supabase.from("locations").select("id, name").eq("organisation_id", ws.organisation.id),
  ]);
  const site = new Map((locations ?? []).map((l) => [l.id, l.name]));
  const total = a.sops.length + a.handovers.length + a.issues.length;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        eyebrow={ws.organisation.name}
        title={t("title")}
        description={total ? t("waiting", { count: total }) : t("description")}
      />

      {total === 0 ? <EmptyState icon={Inbox} title={t("empty")} body={t("emptyBody")} /> : null}

      {a.sops.length ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <BookOpenCheck className="text-accent-text size-5" aria-hidden />
              {t("sops")}
            </CardTitle>
            <CardDescription>{t("sopsHint")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-border flex flex-col divide-y">
              {a.sops.map((s) => (
                <li key={s.versionId} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
                  <div>
                    <Link
                      href={`${base}/sops/${s.documentId}`}
                      className="font-semibold hover:underline"
                    >
                      {s.title} · v{s.versionNo}
                    </Link>
                    {s.changeSummary ? (
                      <p className="text-muted-foreground text-sm">{s.changeSummary}</p>
                    ) : null}
                    <p className="text-muted-foreground text-xs">
                      {t("submittedBy", {
                        name: displayName(people, s.submittedBy) || t("someone"),
                        time: formatDateTime(s.submittedAt),
                      })}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-start gap-3">
                    <ActionForm action={transitionSop}>
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="versionId" value={s.versionId} />
                      <input type="hidden" name="action" value="approve" />
                      <SubmitButton size="sm">
                        <CheckCircle2 aria-hidden />
                        {t("approve")}
                      </SubmitButton>
                    </ActionForm>
                    <details className="group">
                      <summary className="text-primary flex h-9 cursor-pointer list-none items-center text-sm font-semibold hover:underline [&::-webkit-details-marker]:hidden">
                        {t("requestChanges")}
                      </summary>
                      <ActionForm action={transitionSop} className="mt-2 w-full max-w-md">
                        <input type="hidden" name="orgSlug" value={slug} />
                        <input type="hidden" name="versionId" value={s.versionId} />
                        <input type="hidden" name="action" value="reject" />
                        <Label htmlFor={`comment-${s.versionId}`}>{t("whatToChange")}</Label>
                        <Textarea
                          id={`comment-${s.versionId}`}
                          name="comment"
                          rows={3}
                          maxLength={1000}
                          required
                        />
                        <SubmitButton size="sm" variant="secondary" className="self-start">
                          {t("sendBack")}
                        </SubmitButton>
                      </ActionForm>
                    </details>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {a.handovers.length ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MessagesSquare className="text-accent-text size-5" aria-hidden />
              {t("handovers")}
            </CardTitle>
            <CardDescription>{t("handoversHint")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-border flex flex-col divide-y">
              {a.handovers.map((h) => (
                <li
                  key={h.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <Link
                      href={`${base}/handovers/${h.id}`}
                      className="font-semibold hover:underline"
                    >
                      {h.shiftLabel} · {site.get(h.locationId)}
                    </Link>
                    <p className="text-muted-foreground text-xs">
                      {t("submittedBy", {
                        name: displayName(people, h.authorId) || t("someone"),
                        time: formatDateTime(h.submittedAt),
                      })}
                    </p>
                  </div>
                  <ActionForm action={acknowledgeHandover}>
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="handoverId" value={h.id} />
                    <SubmitButton size="sm" variant="secondary">
                      <CheckCircle2 aria-hidden />
                      {t("acknowledge")}
                    </SubmitButton>
                  </ActionForm>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {a.issues.length ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TriangleAlert className="text-accent-text size-5" aria-hidden />
              {t("issues")}
            </CardTitle>
            <CardDescription>{t("issuesHint")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-border flex flex-col divide-y">
              {a.issues.map((i) => (
                <li
                  key={i.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <Link href={`${base}/issues/${i.id}`} className="font-semibold hover:underline">
                      {i.title}
                    </Link>
                    <p className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
                      <Badge tone={SEVERITY_TONE[i.severity as keyof typeof SEVERITY_TONE]}>
                        {ti(`severities.${i.severity}`)}
                      </Badge>
                      {site.get(i.locationId)} · {formatDateTime(i.reportedAt)}
                    </p>
                  </div>
                  <ActionForm action={takeIssue}>
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="issueId" value={i.id} />
                    <SubmitButton size="sm" variant="secondary">
                      <UserCheck aria-hidden />
                      {t("takeIt")}
                    </SubmitButton>
                  </ActionForm>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
