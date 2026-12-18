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
  ArrowRight,
} from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { buttonVariants } from "@/components/ui/button";
import { FeatureCard } from "@/components/ui/feature-card";
import { GlassPanel } from "@/components/ui/glass-panel";
import { SeeMoreLink } from "@/components/ui/see-more-link";
import { ListRows } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { Input, Label, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { canApprove, getApprovals } from "@/components/approvals/approvals";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople, listTeam } from "@/core/people";
import { getWorkspace } from "@/core/tenancy";
import { formatDate, formatDateTime, isoToLondonLocal } from "@/core/time";
import { decideAvailability, decideClaim } from "@/modules/rota/actions";
import { decideRequest } from "@/modules/rota/requests/actions";
import { BulkLeaveList } from "@/modules/rota/requests/components/bulk-leave-list";
import { decideSwap } from "@/modules/rota/planning-actions";
import { mondayOf } from "@/modules/rota/week";
import { transitionSop } from "@/modules/sops/actions";
import { acknowledgeHandover, acknowledgeHandovers } from "@/modules/handovers/actions";
import { takeIssue } from "@/modules/incidents/actions";
import { issueRowView } from "@/modules/incidents/row-view";
import { oldestRequests, type ApprovalKind } from "./_parts/oldest";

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
  const trq = await getTranslations("requests");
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
  // The sections are listed in this order, so the first non-empty one is the first on the page.
  const first = (Object.keys(counts) as (keyof typeof counts)[]).find((k) => counts[k] > 0);
  const member = new Map(team.map((m) => [m.membershipId, m.name]));
  const local = (iso: string) => isoToLondonLocal(iso);
  const reviewLink = (
    <Link
      href={`${base}/approvals/requests`}
      className="text-accent-text inline-flex min-h-11 items-center text-sm font-semibold hover:underline sm:min-h-9"
    >
      {trq("review.link")}
    </Link>
  );

  const kindIcon: Record<ApprovalKind, typeof Inbox> = {
    sops: BookOpenCheck,
    handovers: MessagesSquare,
    issues: TriangleAlert,
    leave: CalendarDays,
    claims: CalendarPlus,
    swaps: Repeat,
    availability: CalendarClock,
  };
  const rowTitle = (kind: ApprovalKind, id: string): string => {
    if (kind === "sops") {
      const s = a.sops.find((x) => x.versionId === id)!;
      return `${s.title} · v${s.versionNo}`;
    }
    if (kind === "handovers") {
      const h = a.handovers.find((x) => x.id === id)!;
      return `${h.shiftLabel} · ${site.get(h.locationId) ?? ""}`;
    }
    if (kind === "issues") return a.issues.find((x) => x.id === id)!.title;
    if (kind === "leave") {
      const l = a.leave.find((x) => x.id === id)!;
      return `${member.get(l.membershipId) ?? t("someone")} · ${l.typeName ?? tr(`leaveKinds.${l.kind}`)}`;
    }
    if (kind === "claims")
      return member.get(a.claims.find((x) => x.id === id)!.membershipId) ?? t("someone");
    const w = a.swaps.find((x) => x.id === id)!;
    return t("swapLine", {
      from: member.get(w.fromMembershipId) ?? t("someone"),
      to: member.get(w.takerMembershipId) ?? t("someone"),
    });
  };
  const oldest = oldestRequests(a);
  const kinds = (Object.keys(counts) as ApprovalKind[]).filter((k) => counts[k] > 0);
  const strips = [1, 2, 3, 4] as const;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <PageHeader
        eyebrow={ws.organisation.name}
        title={t("title")}
        description={total ? t("waiting", { count: total }) : t("description")}
        actions={
          // The old figure card's button, now the hero's main action (same words, same place).
          <Link
            href={first ? `#${first}` : `${base}/actions`}
            className={buttonVariants({ variant: "primary", size: "lg" })}
          >
            {first ? t("hero.link") : t("hero.linkActions")}
            <ArrowRight aria-hidden />
          </Link>
        }
        visual={
          <GlassPanel
            kicker={t("oldest.kicker")}
            title={t("oldest.title")}
            count={total}
            footer={
              first ? <SeeMoreLink href={`#${first}`} total={total} shown={oldest.length} /> : null
            }
          >
            {oldest.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t("hero.none")}</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {oldest.map((r) => {
                  const Icon = kindIcon[r.kind];
                  return (
                    <li key={`${r.kind}-${r.id}`} data-oldest={r.kind}>
                      <a
                        href={`#${r.kind}`}
                        className="hover:bg-surface/60 -mx-2 flex min-h-11 items-center gap-3 rounded-xl px-2 py-1"
                      >
                        <span
                          aria-hidden
                          className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-(image:--band) text-white [&_svg]:size-4"
                        >
                          <Icon />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-bold">
                            {rowTitle(r.kind, r.id)}
                          </span>
                          <span className="text-muted-foreground block truncate text-xs">
                            {t(r.kind)} ·{" "}
                            {r.since
                              ? t("oldest.since", { time: formatDateTime(r.since) })
                              : t("oldest.starts", {
                                  date: formatDate(
                                    r.starts!.length > 10
                                      ? local(r.starts!).slice(0, 10)
                                      : r.starts!,
                                  ),
                                })}
                          </span>
                        </span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}
          </GlassPanel>
        }
      />

      {kinds.length ? (
        <ul aria-label={t("cards.label")} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {kinds.map((k, i) => {
            const Icon = kindIcon[k];
            return (
              <li key={k} className="min-w-0" data-approval-card={k}>
                <FeatureCard strip={strips[i % 4]} icon={<Icon />} title={t(k)} className="h-full">
                  <p className="text-muted-foreground text-sm">
                    {t(`hero.kinds.${k}`, { count: counts[k] })}
                  </p>
                  <a
                    href={`#${k}`}
                    className="text-cta mt-auto inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-bold hover:underline"
                  >
                    {t("cards.open")}
                    <ArrowRight aria-hidden className="size-4" />
                  </a>
                </FeatureCard>
              </li>
            );
          })}
        </ul>
      ) : null}

      {total === 0 ? <EmptyState icon={Inbox} title={t("empty")} body={t("emptyBody")} /> : null}

      {a.sops.length ? (
        <section
          id="sops"
          aria-labelledby="sops-title"
          className="flex scroll-mt-24 flex-col gap-3"
        >
          <SectionHeading
            id="sops-title"
            icon={BookOpenCheck}
            iconTone="accent"
            title={t("sops")}
            count={counts.sops}
            description={t("sopsHint")}
          />
          <ListRows>
            {a.sops.map((s) => (
              <li key={s.versionId} className="flex flex-col gap-3 px-4 py-4">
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
                    <SubmitButton size="sm" className="h-11 sm:h-9">
                      <CheckCircle2 aria-hidden />
                      {t("approve")}
                    </SubmitButton>
                  </ActionForm>
                  <details className="group">
                    <summary className="bg-surface-muted text-primary hover:bg-tint inline-flex min-h-11 cursor-pointer list-none items-center rounded-full px-3.5 text-sm font-semibold sm:min-h-9 [&::-webkit-details-marker]:hidden">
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
                      <SubmitButton
                        size="sm"
                        variant="secondary"
                        className="h-11 self-start sm:h-9"
                      >
                        {t("sendBack")}
                      </SubmitButton>
                    </ActionForm>
                  </details>
                </div>
              </li>
            ))}
          </ListRows>
        </section>
      ) : null}

      {a.handovers.length ? (
        <section
          id="handovers"
          aria-labelledby="handovers-title"
          className="flex scroll-mt-24 flex-col gap-3"
        >
          <SectionHeading
            id="handovers-title"
            icon={MessagesSquare}
            iconTone="accent"
            title={t("handovers")}
            count={counts.handovers}
            description={t("handoversHint")}
            action={
              a.handovers.length > 1 ? (
                <ActionForm action={acknowledgeHandovers}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  {a.handovers.map((h) => (
                    <input key={h.id} type="hidden" name="handoverId" value={h.id} />
                  ))}
                  <SubmitButton size="sm" className="h-11 sm:h-9" variant="secondary">
                    <CheckCircle2 aria-hidden />
                    {t("markAllRead")}
                  </SubmitButton>
                </ActionForm>
              ) : undefined
            }
          />
          <ListRows>
            {a.handovers.map((h) => (
              <li
                key={h.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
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
                  <SubmitButton size="sm" className="h-11 sm:h-9" variant="secondary">
                    <CheckCircle2 aria-hidden />
                    {t("acknowledge")}
                  </SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ListRows>
        </section>
      ) : null}

      {a.issues.length ? (
        <section
          id="issues"
          aria-labelledby="issues-title"
          className="flex scroll-mt-24 flex-col gap-3"
        >
          <SectionHeading
            id="issues-title"
            icon={TriangleAlert}
            iconTone="accent"
            title={t("issues")}
            count={counts.issues}
            description={t("issuesHint")}
          />
          <ListRows>
            {a.issues.map((i) => (
              <li
                key={i.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <Link href={`${base}/issues/${i.id}`} className="font-semibold hover:underline">
                    {i.title}
                  </Link>
                  <p className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
                    <Badge tone={issueRowView({ severity: i.severity, status: "open" }).pill}>
                      {ti(`severities.${i.severity}`)}
                    </Badge>
                    {site.get(i.locationId)} · {formatDateTime(i.reportedAt)}
                  </p>
                </div>
                <ActionForm action={takeIssue}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="issueId" value={i.id} />
                  <SubmitButton size="sm" className="h-11 sm:h-9" variant="secondary">
                    <UserCheck aria-hidden />
                    {t("takeIt")}
                  </SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ListRows>
        </section>
      ) : null}

      {a.leave.length ? (
        <section
          id="leave"
          aria-labelledby="leave-title"
          className="flex scroll-mt-24 flex-col gap-3"
        >
          <SectionHeading
            id="leave-title"
            icon={CalendarDays}
            iconTone="accent"
            title={t("leave")}
            count={counts.leave}
            description={t("leaveHint")}
            action={reviewLink}
          />
          <BulkLeaveList
            orgSlug={slug}
            me={ws.user.fullName || ws.user.email || ""}
            rows={a.leave.map((l) => ({
              id: l.id,
              name: member.get(l.membershipId) ?? t("someone"),
              body: (
                <>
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
                    <span className="mt-2 flex flex-wrap gap-2">
                      <Link
                        href={`${base}/rota?week=${mondayOf(l.startsOn)}`}
                        className="bg-surface-muted text-primary hover:bg-tint inline-flex min-h-11 items-center rounded-full px-3.5 text-sm font-semibold sm:min-h-9"
                      >
                        {t("openRota")}
                      </Link>
                      <Link
                        href={`${base}/approvals/requests?person=${l.membershipId}`}
                        className="bg-surface-muted text-primary hover:bg-tint inline-flex min-h-11 items-center rounded-full px-3.5 text-sm font-semibold sm:min-h-9"
                      >
                        {trq("review.link")}
                      </Link>
                    </span>
                  </div>
                  <ActionForm action={decideRequest} className="flex-row flex-wrap items-end gap-3">
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="kind" value="leave" />
                    <input type="hidden" name="requestId" value={l.id} />
                    <div className="flex min-w-56 flex-1 flex-col gap-1">
                      <Label htmlFor={`leave-note-${l.id}`}>{t("decisionNote")}</Label>
                      <Input id={`leave-note-${l.id}`} name="note" maxLength={300} />
                    </div>
                    <SubmitButton size="sm" className="h-11 sm:h-9" name="decision" value="approve">
                      <CheckCircle2 aria-hidden />
                      {t("approveLeave")}
                    </SubmitButton>
                    <SubmitButton
                      size="sm"
                      className="h-11 sm:h-9"
                      variant="secondary"
                      name="decision"
                      value="decline"
                    >
                      {t("declineLeave")}
                    </SubmitButton>
                    <SubmitButton
                      size="sm"
                      className="h-11 sm:h-9"
                      variant="ghost"
                      name="decision"
                      value="clarify"
                    >
                      {trq("review.ask")}
                    </SubmitButton>
                  </ActionForm>
                </>
              ),
            }))}
          />
        </section>
      ) : null}

      {a.claims.length ? (
        <section
          id="claims"
          aria-labelledby="claims-title"
          className="flex scroll-mt-24 flex-col gap-3"
        >
          <SectionHeading
            id="claims-title"
            icon={CalendarPlus}
            iconTone="accent"
            title={t("claims")}
            count={counts.claims}
            description={t("claimsHint")}
          />
          <ListRows>
            {a.claims.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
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
                  <SubmitButton size="sm" className="h-11 sm:h-9" name="decision" value="approved">
                    <CheckCircle2 aria-hidden />
                    {t("approveClaim")}
                  </SubmitButton>
                  <SubmitButton
                    size="sm"
                    className="h-11 sm:h-9"
                    variant="secondary"
                    name="decision"
                    value="declined"
                  >
                    {t("declineClaim")}
                  </SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ListRows>
        </section>
      ) : null}

      {a.swaps.length ? (
        <section
          id="swaps"
          aria-labelledby="swaps-title"
          className="flex scroll-mt-24 flex-col gap-3"
        >
          <SectionHeading
            id="swaps-title"
            icon={Repeat}
            iconTone="accent"
            title={t("swaps")}
            count={counts.swaps}
            description={t("swapsHint")}
          />
          <ListRows>
            {a.swaps.map((w) => (
              <li
                key={w.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 text-sm">
                  <p className="font-semibold">
                    {t("swapLine", {
                      from: member.get(w.fromMembershipId) ?? t("someone"),
                      to: member.get(w.takerMembershipId) ?? t("someone"),
                    })}
                  </p>
                  <p>
                    {formatDate(local(w.startsAt).slice(0, 10))} {local(w.startsAt).slice(11, 16)}–
                    {local(w.endsAt).slice(11, 16)} · {site.get(w.locationId)}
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
                  <SubmitButton size="sm" className="h-11 sm:h-9" name="decision" value="approved">
                    <CheckCircle2 aria-hidden />
                    {t("approveSwap")}
                  </SubmitButton>
                  <SubmitButton
                    size="sm"
                    className="h-11 sm:h-9"
                    variant="secondary"
                    name="decision"
                    value="declined"
                  >
                    {t("declineClaim")}
                  </SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ListRows>
        </section>
      ) : null}

      {a.availability.length ? (
        <section
          id="availability"
          aria-labelledby="availability-title"
          className="flex scroll-mt-24 flex-col gap-3"
        >
          <SectionHeading
            id="availability-title"
            icon={CalendarClock}
            iconTone="accent"
            title={t("availability")}
            count={counts.availability}
            description={t("availabilityHint")}
            action={reviewLink}
          />
          <ActionForm action={decideAvailability} className="flex flex-col gap-4">
            <input type="hidden" name="orgSlug" value={slug} />
            <ListRows>
              {a.availability.map((v) => (
                <li key={v.id} className="px-4 py-3">
                  <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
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
                      {v.weekday !== null
                        ? `${tw(String(v.weekday))} `
                        : `${formatDate(v.startsOn)}${v.endsOn !== v.startsOn ? ` – ${formatDate(v.endsOn)}` : ""} `}
                      {v.startTime && v.endTime
                        ? `${v.startTime.slice(0, 5)}–${v.endTime.slice(0, 5)}`
                        : tr("notAvailableAllDay")}
                      {v.weekday !== null && (v.startsOn || v.endsOn) ? (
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
            </ListRows>
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex min-w-56 flex-1 flex-col gap-1">
                <Label htmlFor="availability-note">{t("decisionNote")}</Label>
                <Input id="availability-note" name="note" maxLength={200} />
              </div>
              <SubmitButton size="sm" className="h-11 sm:h-9" name="decision" value="approve">
                <CheckCircle2 aria-hidden />
                {t("approveSelected")}
              </SubmitButton>
              <SubmitButton
                size="sm"
                className="h-11 sm:h-9"
                variant="secondary"
                name="decision"
                value="decline"
              >
                {t("declineSelected")}
              </SubmitButton>
            </div>
          </ActionForm>
        </section>
      ) : null}
    </div>
  );
}
