import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import {
  BookOpenCheck,
  CalendarDays,
  CalendarPlus,
  CalendarClock,
  Repeat,
  CheckCircle2,
  Inbox,
  MessagesSquare,
  TriangleAlert,
  UserCheck,
} from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { HeroCard } from "@/components/ui/hero-card";
import { cappedTotal, largestKind } from "@/core/hero-figures";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { Input, Label, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { APPROVAL_LIMITS, canApprove, getApprovals } from "@/components/approvals/approvals";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople, listTeam } from "@/core/people";
import { getWorkspace } from "@/core/tenancy";
import { formatDate, formatDateTime, isoToLondonLocal } from "@/core/time";
import { decideAvailability, decideClaim, decideLeave } from "@/modules/rota/actions";
import { decideSwap } from "@/modules/rota/planning-actions";
import { mondayOf } from "@/modules/rota/week";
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
  const tr = await getTranslations("rota");
  const tw = await getTranslations("rota.weekdays");
  const [a, people, team, { data: locations }] = await Promise.all([
    getApprovals(ws),
    listPeople(ws),
    listTeam(ws),
    supabase.from("locations").select("id, name").eq("organisation_id", ws.organisation.id),
  ]);
  const site = new Map((locations ?? []).map((l) => [l.id, l.name]));
  const counts = {
    sops: a.sops.length,
    handovers: a.handovers.length,
    issues: a.issues.length,
    leave: a.leave.length,
    claims: a.claims.length,
    swaps: a.swaps.length,
    availability: a.availability.length,
  };
  const total = Object.values(counts).reduce((n, c) => n + c, 0);
  const largest = largestKind(counts);
  // The sections are listed in this order, so the first non-empty one is the first on the page.
  const first = (Object.keys(counts) as (keyof typeof counts)[]).find((k) => counts[k] > 0);
  const member = new Map(team.map((m) => [m.membershipId, m.name]));
  const local = (iso: string) => isoToLondonLocal(iso);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        eyebrow={ws.organisation.name}
        title={t("title")}
        description={total ? t("waiting", { count: total }) : t("description")}
      />

      <HeroCard
        title={t("hero.title")}
        value={cappedTotal(counts, {
          sops: APPROVAL_LIMITS.each,
          handovers: APPROVAL_LIMITS.each,
          issues: APPROVAL_LIMITS.each,
          leave: APPROVAL_LIMITS.each,
          claims: APPROVAL_LIMITS.each,
          swaps: APPROVAL_LIMITS.each,
          availability: APPROVAL_LIMITS.availability,
        })}
        note={largest ? t(`hero.kinds.${largest.kind}`, { count: largest.count }) : undefined}
        zeroNote={t("hero.none")}
        href={first ? `#${first}` : `${base}/actions`}
        linkLabel={first ? t("hero.link") : t("hero.linkActions")}
      />

      {total === 0 ? <EmptyState icon={Inbox} title={t("empty")} body={t("emptyBody")} /> : null}

      {a.sops.length ? (
        <Card id="sops" className="scroll-mt-24">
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
        <Card id="handovers" className="scroll-mt-24">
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
        <Card id="issues" className="scroll-mt-24">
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

      {a.leave.length ? (
        <Card id="leave" className="scroll-mt-24">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarDays className="text-accent-text size-5" aria-hidden />
              {t("leave")}
            </CardTitle>
            <CardDescription>{t("leaveHint")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-border flex flex-col divide-y">
              {a.leave.map((l) => (
                <li key={l.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
                  <div>
                    <p className="font-semibold">{member.get(l.membershipId) ?? t("someone")}</p>
                    <p className="text-sm">
                      {t("leaveLine", {
                        kind: l.typeName ?? tr(`leaveKinds.${l.kind}`),
                        from: formatDate(l.startsOn),
                        to: formatDate(l.endsOn),
                      })}
                    </p>
                    {l.note ? <p className="text-muted-foreground text-sm">{l.note}</p> : null}
                    <Link
                      href={`${base}/rota?week=${mondayOf(l.startsOn)}`}
                      className="text-primary text-xs font-semibold hover:underline"
                    >
                      {t("openRota")}
                    </Link>
                  </div>
                  <ActionForm action={decideLeave} className="flex-row flex-wrap items-end gap-3">
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="leaveId" value={l.id} />
                    <div className="flex min-w-56 flex-1 flex-col gap-1">
                      <Label htmlFor={`leave-note-${l.id}`}>{t("decisionNote")}</Label>
                      <Input id={`leave-note-${l.id}`} name="decisionNote" maxLength={300} />
                    </div>
                    <SubmitButton size="sm" name="decision" value="approved">
                      <CheckCircle2 aria-hidden />
                      {t("approveLeave")}
                    </SubmitButton>
                    <SubmitButton size="sm" variant="secondary" name="decision" value="declined">
                      {t("declineLeave")}
                    </SubmitButton>
                  </ActionForm>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {a.claims.length ? (
        <Card id="claims" className="scroll-mt-24">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarPlus className="text-accent-text size-5" aria-hidden />
              {t("claims")}
            </CardTitle>
            <CardDescription>{t("claimsHint")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-border flex flex-col divide-y">
              {a.claims.map((c) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="font-semibold">{member.get(c.membershipId) ?? t("someone")}</p>
                    <Link
                      href={`${base}/rota?week=${mondayOf(local(c.startsAt).slice(0, 10))}`}
                      className="text-sm hover:underline"
                    >
                      {t("claimLine", {
                        day: formatDate(local(c.startsAt).slice(0, 10)),
                        start: local(c.startsAt).slice(11, 16),
                        end: local(c.endsAt).slice(11, 16),
                        place: site.get(c.locationId) ?? "",
                      })}
                    </Link>
                  </div>
                  <ActionForm action={decideClaim} className="flex-row flex-wrap gap-2">
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="claimId" value={c.id} />
                    <SubmitButton size="sm" name="decision" value="approved">
                      <CheckCircle2 aria-hidden />
                      {t("approveClaim")}
                    </SubmitButton>
                    <SubmitButton size="sm" variant="secondary" name="decision" value="declined">
                      {t("declineClaim")}
                    </SubmitButton>
                  </ActionForm>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {a.swaps.length ? (
        <Card id="swaps" className="scroll-mt-24">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Repeat className="text-accent-text size-5" aria-hidden />
              {t("swaps")}
            </CardTitle>
            <CardDescription>{t("swapsHint")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-border flex flex-col divide-y">
              {a.swaps.map((w) => (
                <li
                  key={w.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 text-sm">
                    <p className="font-semibold">
                      {t("swapLine", {
                        from: member.get(w.fromMembershipId) ?? t("someone"),
                        to: member.get(w.takerMembershipId) ?? t("someone"),
                      })}
                    </p>
                    <p>
                      {formatDate(local(w.startsAt).slice(0, 10))} {local(w.startsAt).slice(11, 16)}
                      –{local(w.endsAt).slice(11, 16)} · {site.get(w.locationId)}
                    </p>
                    {w.returnStartsAt && w.returnEndsAt ? (
                      <p className="text-muted-foreground">
                        {t("swapBack", {
                          when: `${formatDate(local(w.returnStartsAt).slice(0, 10))} ${local(w.returnStartsAt).slice(11, 16)}–${local(w.returnEndsAt).slice(11, 16)}`,
                        })}
                      </p>
                    ) : null}
                  </div>
                  <ActionForm action={decideSwap} className="flex-row flex-wrap gap-2">
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="swapId" value={w.id} />
                    <SubmitButton size="sm" name="decision" value="approved">
                      <CheckCircle2 aria-hidden />
                      {t("approveSwap")}
                    </SubmitButton>
                    <SubmitButton size="sm" variant="secondary" name="decision" value="declined">
                      {t("declineClaim")}
                    </SubmitButton>
                  </ActionForm>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {a.availability.length ? (
        <Card id="availability" className="scroll-mt-24">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarClock className="text-accent-text size-5" aria-hidden />
              {t("availability")}
            </CardTitle>
            <CardDescription>{t("availabilityHint")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={decideAvailability} className="flex flex-col gap-4">
              <input type="hidden" name="orgSlug" value={slug} />
              <ul className="divide-border flex flex-col divide-y">
                {a.availability.map((v) => (
                  <li key={v.id} className="py-2 first:pt-0">
                    <label className="flex items-start gap-3 text-sm">
                      <input
                        type="checkbox"
                        name="availabilityId"
                        value={v.id}
                        defaultChecked
                        className="accent-primary mt-1 size-4"
                      />
                      <span>
                        <span className="font-semibold">
                          {member.get(v.membershipId) ?? t("someone")}
                        </span>
                        {" · "}
                        {tw(String(v.weekday))}{" "}
                        {v.startTime && v.endTime
                          ? `${v.startTime.slice(0, 5)}–${v.endTime.slice(0, 5)}`
                          : tr("notAvailableAllDay")}
                        {v.startsOn || v.endsOn ? (
                          <span className="text-muted-foreground block">
                            {t("availabilityDates", {
                              from: v.startsOn ? formatDate(v.startsOn) : "—",
                              to: v.endsOn ? formatDate(v.endsOn) : "—",
                            })}
                          </span>
                        ) : null}
                        {v.note ? (
                          <span className="text-muted-foreground block">{v.note}</span>
                        ) : null}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex min-w-56 flex-1 flex-col gap-1">
                  <Label htmlFor="availability-note">{t("decisionNote")}</Label>
                  <Input id="availability-note" name="note" maxLength={200} />
                </div>
                <SubmitButton size="sm" name="decision" value="approve">
                  <CheckCircle2 aria-hidden />
                  {t("approveSelected")}
                </SubmitButton>
                <SubmitButton size="sm" variant="secondary" name="decision" value="decline">
                  {t("declineSelected")}
                </SubmitButton>
              </div>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
