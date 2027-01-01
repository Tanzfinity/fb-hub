import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { BoxRow } from "@/components/ui/box-row";
import { LinkTabs } from "@/components/ui/link-tabs";
import { TintBox, type BoxTone } from "@/components/ui/tint-box";
import { EmptyState } from "@/components/ui/feedback";
import { Input, Label, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { canApprove, getApprovals } from "@/components/approvals/approvals";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { displayName, listFormerPeople, listPeopleEver, listTeam } from "@/core/people";
import { formatPence } from "@/core/money";
import { getWorkspace } from "@/core/tenancy";
import { formatDate, formatDateTime, isoToLondonLocal } from "@/core/time";
import { decideAvailability, decideClaim } from "@/modules/rota/actions";
import { loadLeaveChecks } from "@/modules/rota/requests/load-leave-checks";
import { BulkLeaveList } from "@/modules/rota/requests/components/bulk-leave-list";
import {
  LeaveDecision,
  LeaveQuickDecision,
} from "@/modules/rota/requests/components/leave-decision";
import { decideSwap } from "@/modules/rota/planning-actions";
import { mondayOf } from "@/modules/rota/week";
import { transitionSop } from "@/modules/sops/actions";
import { acknowledgeHandover, acknowledgeHandovers } from "@/modules/handovers/actions";
import { takeIssue } from "@/modules/incidents/actions";
import { issueRowView } from "@/modules/incidents/row-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("approvals");
  return { title: t("title") };
}

const KINDS = [
  "bills",
  "sops",
  "handovers",
  "issues",
  "leave",
  "claims",
  "swaps",
  "availability",
] as const;
type Kind = (typeof KINDS)[number];
const TONES: BoxTone[] = ["peach", "mauve", "cream"];
/** Rows of each kind under All, as on My work; the kind's own tab has them all. */
const SHOWN = 3;

/** The buttons of a row, as on My work: under the line on a phone, at the end on a computer. */
const BUTTONS =
  "flex flex-row flex-wrap gap-2.5 px-4 pt-1 pb-4 md:max-w-xl md:justify-end md:gap-2 md:p-0";
const SUMMARY =
  "text-accent-text inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold hover:underline";
const TEXT_LINK =
  "text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline";

/**
 * Everything waiting on this manager's decision, drawn as My work is: one tinted box for each
 * kind, one line for each request with its buttons, and the note behind its own words.
 */
export default async function ApprovalsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/approvals">) {
  const [{ orgSlug }, sp] = await Promise.all([params, searchParams]);
  const ws = await getWorkspace(orgSlug);
  if (!canApprove(ws)) notFound();
  const slug = ws.organisation.slug;
  const base = `/app/${slug}`;

  const supabase = await createClient();
  const [t, ti, tr, tw, trq, tin] = await Promise.all([
    getTranslations("approvals"),
    getTranslations("incidents"),
    getTranslations("rota"),
    getTranslations("rota.weekdays"),
    getTranslations("requests"),
    getTranslations("inbox"),
  ]);
  const [a, people, team, former, { data: locations }] = await Promise.all([
    getApprovals(ws),
    listPeopleEver(ws),
    listTeam(ws),
    listFormerPeople(ws),
    loaded(supabase.from("locations").select("id, name").eq("organisation_id", ws.organisation.id)),
  ]);
  const checks = await loadLeaveChecks(
    ws,
    a.leave.map((l) => l.id),
  );
  const site = new Map((locations ?? []).map((l) => [l.id, l.name]));
  const total = KINDS.reduce((n, k) => n + a[k].length, 0);
  const kinds = KINDS.filter((k) => a[k].length > 0);
  const only = kinds.find((k) => k === sp.kind) ?? null;
  const several = only === "leave" && sp.several === "1" && a.leave.length > 1;
  const member = new Map([...former, ...team].map((m) => [m.membershipId, m.name]));
  const someone = (id: string) => member.get(id) ?? t("someone");
  const local = (iso: string) => isoToLondonLocal(iso);
  const times = (from: string, to: string) =>
    `${formatDate(local(from).slice(0, 10))} ${local(from).slice(11, 16)}–${local(to).slice(11, 16)}`;
  const tabHref = (k: Kind) => `${base}/approvals?kind=${k}`;

  const reviewLink = (
    <Link href={`${base}/approvals/requests`} className={TEXT_LINK}>
      {trq("review.link")}
    </Link>
  );
  const openButton = (href: string, name: string) => (
    <Button asChild variant="secondary">
      <Link href={href}>
        <span>
          {tin("open")}
          <span className="sr-only">, {name}</span>
        </span>
      </Link>
    </Button>
  );
  const named = (label: string, name: string) => (
    <span>
      {label}
      <span className="sr-only">, {name}</span>
    </span>
  );
  /** Under All only the first rows of each kind. */
  const some = <T,>(rows: T[]) => (only ? rows : rows.slice(0, SHOWN));

  const rowsOf: Record<Kind, () => React.ReactNode> = {
    // Opened first: a bill is approved beside its photo and its delivery.
    bills: () =>
      some(a.bills).map((b) => (
        <BoxRow
          key={b.id}
          href={`${base}/finance/costs/${b.id}`}
          title={b.supplier_name}
          sub={[
            b.reference,
            b.due_date && t("billDue", { day: formatDate(b.due_date) }),
            b.location_id && site.get(b.location_id),
          ]
            .filter(Boolean)
            .join(", ")}
          word={formatPence(b.is_credit ? -b.pence : b.pence)}
          open={tin("open")}
          buttons={
            <div className={BUTTONS}>
              {openButton(`${base}/finance/costs/${b.id}`, b.supplier_name)}
            </div>
          }
        />
      )),
    sops: () =>
      some(a.sops).map((s) => {
        const name = `${s.title} · v${s.versionNo}`;
        const hidden = (
          <>
            <input type="hidden" name="orgSlug" value={slug} />
            <input type="hidden" name="versionId" value={s.versionId} />
          </>
        );
        return (
          <BoxRow
            key={s.versionId}
            href={`${base}/sops/${s.documentId}`}
            title={name}
            sub={
              <>
                {t("submittedBy", {
                  name: displayName(people, s.submittedBy) || t("someone"),
                  time: formatDateTime(s.submittedAt),
                })}
                {s.changeSummary ? <span className="block">{s.changeSummary}</span> : null}
              </>
            }
            word={null}
            open={tin("open")}
            buttons={
              <div className={BUTTONS}>
                {openButton(`${base}/sops/${s.documentId}`, name)}
                <ActionForm action={transitionSop}>
                  {hidden}
                  <input type="hidden" name="action" value="approve" />
                  <SubmitButton>{named(t("approve"), name)}</SubmitButton>
                </ActionForm>
              </div>
            }
            more={
              <details className="px-5 pb-3">
                <summary className={SUMMARY}>{named(t("requestChanges"), name)}</summary>
                <ActionForm action={transitionSop} className="w-full max-w-xl pt-1 pb-2">
                  {hidden}
                  <input type="hidden" name="action" value="reject" />
                  <Label htmlFor={`comment-${s.versionId}`}>{t("whatToChange")}</Label>
                  <Textarea
                    id={`comment-${s.versionId}`}
                    name="comment"
                    rows={3}
                    maxLength={1000}
                    required
                  />
                  <SubmitButton variant="secondary" className="self-start">
                    {t("sendBack")}
                  </SubmitButton>
                </ActionForm>
              </details>
            }
          />
        );
      }),
    handovers: () =>
      some(a.handovers).map((h) => {
        const name = `${h.shiftLabel} · ${site.get(h.locationId) ?? ""}`;
        return (
          <BoxRow
            key={h.id}
            href={`${base}/handovers/${h.id}`}
            title={name}
            sub={t("submittedBy", {
              name: displayName(people, h.authorId) || t("someone"),
              time: formatDateTime(h.submittedAt),
            })}
            word={null}
            open={tin("open")}
            buttons={
              <div className={BUTTONS}>
                {openButton(`${base}/handovers/${h.id}`, name)}
                <ActionForm action={acknowledgeHandover}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="handoverId" value={h.id} />
                  <SubmitButton>{named(t("acknowledge"), name)}</SubmitButton>
                </ActionForm>
              </div>
            }
          />
        );
      }),
    issues: () =>
      some(a.issues).map((i) => (
        <BoxRow
          key={i.id}
          href={`${base}/issues/${i.id}`}
          title={i.title}
          sub={[site.get(i.locationId), formatDateTime(i.reportedAt)].filter(Boolean).join(" · ")}
          word={ti(`severities.${i.severity}`)}
          alert={issueRowView({ severity: i.severity, status: "open" }).tone === "danger"}
          open={tin("open")}
          buttons={
            <div className={BUTTONS}>
              {openButton(`${base}/issues/${i.id}`, i.title)}
              <ActionForm action={takeIssue}>
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="issueId" value={i.id} />
                <SubmitButton>{named(t("takeIt"), i.title)}</SubmitButton>
              </ActionForm>
            </div>
          }
        />
      )),
    leave: () =>
      some(a.leave).map((l) => {
        const name = someone(l.membershipId);
        return (
          <BoxRow
            key={l.id}
            href={`${base}/approvals/requests?person=${l.membershipId}`}
            title={name}
            sub={t("leaveLine", {
              kind: l.typeName ?? tr(`leaveKinds.${l.kind}`),
              from: formatDate(l.startsOn),
              to: formatDate(l.endsOn),
            })}
            word={null}
            open={tin("open")}
            buttons={
              <LeaveQuickDecision orgSlug={slug} id={l.id} name={name} check={checks.get(l.id)} />
            }
            more={
              <details className="px-5 pb-3">
                <summary className={SUMMARY}>{named(tin("noteOrQuestion"), name)}</summary>
                <div className="flex flex-col gap-3 pt-1 pb-2">
                  <LeaveDecision orgSlug={slug} request={l} name={name} check={checks.get(l.id)} />
                </div>
              </details>
            }
          />
        );
      }),
    claims: () =>
      some(a.claims).map((c) => {
        const name = someone(c.membershipId);
        const week = `${base}/rota?week=${mondayOf(local(c.startsAt).slice(0, 10))}`;
        return (
          <BoxRow
            key={c.id}
            href={week}
            title={name}
            sub={t("claimLine", {
              day: formatDate(local(c.startsAt).slice(0, 10)),
              start: local(c.startsAt).slice(11, 16),
              end: local(c.endsAt).slice(11, 16),
              place: site.get(c.locationId) ?? "",
            })}
            word={null}
            open={tin("open")}
            buttons={
              <ActionForm action={decideClaim} className={BUTTONS}>
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="claimId" value={c.id} />
                {openButton(week, `${t("openRota")}, ${name}`)}
                <SubmitButton variant="secondary" name="decision" value="declined">
                  {named(t("declineClaim"), name)}
                </SubmitButton>
                <SubmitButton name="decision" value="approved">
                  {named(t("approveClaim"), name)}
                </SubmitButton>
              </ActionForm>
            }
          />
        );
      }),
    swaps: () =>
      some(a.swaps).map((w) => {
        const name = t("swapLine", {
          from: someone(w.fromMembershipId),
          to: someone(w.takerMembershipId),
        });
        return (
          <BoxRow
            key={w.id}
            href={`${base}/rota?week=${mondayOf(local(w.startsAt).slice(0, 10))}`}
            title={name}
            sub={
              <>
                {`${times(w.startsAt, w.endsAt)} · ${site.get(w.locationId) ?? ""}`}
                {w.returnStartsAt && w.returnEndsAt ? (
                  <span className="block">
                    {t("swapBack", { when: times(w.returnStartsAt, w.returnEndsAt) })}
                  </span>
                ) : null}
              </>
            }
            word={null}
            open={tin("open")}
            buttons={
              <ActionForm action={decideSwap} className={BUTTONS}>
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="swapId" value={w.id} />
                <SubmitButton variant="secondary" name="decision" value="declined">
                  {named(t("declineClaim"), name)}
                </SubmitButton>
                <SubmitButton name="decision" value="approved">
                  {named(t("approveSwap"), name)}
                </SubmitButton>
              </ActionForm>
            }
          />
        );
      }),
    // One form with ticks. Every ticked row is on screen: never "Show more" here, or people would
    // approve times they had not seen.
    availability: () =>
      some(a.availability).map((v) => (
        <li key={v.id} className="border-border border-t px-5 py-2 first:border-t-0">
          <label className="flex min-h-11 cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              name="availabilityId"
              value={v.id}
              defaultChecked
              className="accent-primary size-5 shrink-0"
            />
            <span className="min-w-0">
              <span className="block font-bold">{someone(v.membershipId)}</span>
              <span className="text-muted-foreground block text-[15px] break-words">
                {v.weekday !== null
                  ? `${tw(String(v.weekday))} `
                  : `${formatDate(v.startsOn)}${v.endsOn !== v.startsOn ? ` – ${formatDate(v.endsOn)}` : ""} `}
                {v.startTime && v.endTime
                  ? `${v.startTime.slice(0, 5)}–${v.endTime.slice(0, 5)}`
                  : tr("notAvailableAllDay")}
                {v.weekday !== null && (v.startsOn || v.endsOn) ? (
                  <span className="block">
                    {t("availabilityDates", {
                      from: v.startsOn ? formatDate(v.startsOn) : "—",
                      to: v.endsOn ? formatDate(v.endsOn) : "—",
                    })}
                  </span>
                ) : null}
                {v.note ? <span className="block">{v.note}</span> : null}
              </span>
            </span>
          </label>
        </li>
      )),
  };

  const action: Partial<Record<Kind, React.ReactNode>> = {
    leave: reviewLink,
    availability: reviewLink,
    // Only where every handover it marks is on screen.
    handovers:
      a.handovers.length > 1 && (only !== null || a.handovers.length <= SHOWN) ? (
        <ActionForm action={acknowledgeHandovers}>
          <input type="hidden" name="orgSlug" value={slug} />
          {a.handovers.map((h) => (
            <input key={h.id} type="hidden" name="handoverId" value={h.id} />
          ))}
          <SubmitButton variant="secondary">{t("markAllRead")}</SubmitButton>
        </ActionForm>
      ) : undefined,
  };

  const list = (k: Kind) => (
    <ul className="border-border border-t" aria-label={t(k)}>
      {rowsOf[k]()}
    </ul>
  );

  return (
    <div className="flex w-full flex-col gap-3.5 md:gap-[22px]">
      <PageHeader
        title={t("title")}
        description={total ? t("waiting", { count: total }) : t("description")}
        actions={
          a.leave.length > 1 ? (
            <Button asChild variant="secondary">
              <Link href={several ? tabHref("leave") : `${tabHref("leave")}&several=1`}>
                {tin(several ? "severalDone" : "several")}
              </Link>
            </Button>
          ) : undefined
        }
      />

      {kinds.length > 1 ? (
        <LinkTabs
          label={t("tabsLabel")}
          tabs={[
            {
              href: `${base}/approvals`,
              label: `${tin("tabs.all")} ${total}`,
              active: only === null,
            },
            ...kinds.map((k) => ({
              href: tabHref(k),
              label: `${t(k)} ${a[k].length}`,
              active: only === k,
            })),
          ]}
        />
      ) : null}

      {total === 0 ? <EmptyState title={t("empty")} body={t("emptyBody")} /> : null}

      {several ? (
        <section aria-labelledby="leave-title" className="flex flex-col gap-3">
          <h2 id="leave-title" className="sr-only">
            {t("leave")}
          </h2>
          <p className="text-muted-foreground flex flex-wrap items-center justify-between gap-x-4">
            {t("leaveHint")}
            {reviewLink}
          </p>
          <BulkLeaveList
            orgSlug={slug}
            me={ws.user.fullName || ws.user.email || ""}
            rows={a.leave.map((l) => ({
              id: l.id,
              name: someone(l.membershipId),
              body: (
                <>
                  <div>
                    <p className="font-bold">{someone(l.membershipId)}</p>
                    <p className="text-muted-foreground text-[15px]">
                      {t("leaveLine", {
                        kind: l.typeName ?? tr(`leaveKinds.${l.kind}`),
                        from: formatDate(l.startsOn),
                        to: formatDate(l.endsOn),
                      })}
                    </p>
                  </div>
                  <LeaveDecision
                    orgSlug={slug}
                    request={l}
                    name={someone(l.membershipId)}
                    check={checks.get(l.id)}
                  />
                </>
              ),
            }))}
          />
        </section>
      ) : (
        (only ? [only] : kinds).map((k, i) => (
          <TintBox
            key={k}
            id={k}
            data-approval={k}
            heading="h2"
            title={t(k)}
            count={a[k].length}
            tone={TONES[i % TONES.length]}
            description={t(`${k}Hint`)}
            action={action[k]}
            className="scroll-mt-24"
          >
            {k === "availability" ? (
              <ActionForm action={decideAvailability} className="gap-0">
                <input type="hidden" name="orgSlug" value={slug} />
                {list(k)}
                <div className="border-border flex flex-col gap-2 border-t px-5 pt-2 pb-4">
                  <details>
                    <summary className={SUMMARY}>{t("addNote")}</summary>
                    <div className="flex max-w-xl flex-col gap-1.5 pb-2">
                      <Label htmlFor="availability-note">{t("decisionNote")}</Label>
                      <Input id="availability-note" name="note" maxLength={200} />
                    </div>
                  </details>
                  <div className="flex flex-wrap gap-2">
                    <SubmitButton name="decision" value="approve">
                      {t("approveSelected")}
                    </SubmitButton>
                    <SubmitButton variant="secondary" name="decision" value="decline">
                      {t("declineSelected")}
                    </SubmitButton>
                  </div>
                </div>
              </ActionForm>
            ) : (
              list(k)
            )}
            {!only && a[k].length > SHOWN ? (
              <Link
                href={tabHref(k)}
                className="border-border text-accent-text flex min-h-12 items-center border-t px-5 font-bold underline-offset-4 hover:underline"
              >
                {named(tin("seeMore", { count: a[k].length - SHOWN }), t(k))}
              </Link>
            ) : null}
          </TintBox>
        ))
      )}

      <p>
        <Link href={`${base}/actions`} className={TEXT_LINK}>
          {tin("actionCentre")}
        </Link>
      </p>
    </div>
  );
}
