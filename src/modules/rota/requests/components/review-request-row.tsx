import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Label, Textarea } from "@/components/ui/form-controls";
import { formatDate, isoToLondonLocal } from "@/core/time";
import { mondayOf } from "@/modules/rota/week";
import { OPEN_STATUSES, STATUS_TONE } from "../logic";
import type { ReviewItem } from "../data";
import { decideRequest } from "../actions";
import type { LeaveCheck } from "../leave-check";
import { LeaveCheckLines } from "./leave-check-lines";
import { kindText, RequestHistory, RequestStatus, whenText } from "./request-parts";

const span = (from: string, to: string) =>
  from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`;
const shiftText = (s: { startsAt: string; endsAt: string }) => {
  const a = isoToLondonLocal(s.startsAt);
  return `${formatDate(a.slice(0, 10))} ${a.slice(11, 16)}–${isoToLondonLocal(s.endsAt).slice(11, 16)}`;
};

/** At most this many of a person's shifts, or of others who are off, then "and n more". */
const LISTED = 6;

/** One quiet line of cover: its name, then what was found. */
function CoverLine({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-2">
      <dt className="font-semibold">{name}</dt>
      <dd className="text-muted-foreground min-w-0 flex-1 basis-60 tabular-nums">{children}</dd>
    </div>
  );
}

/**
 * One request for a manager: who, what, the person's note, cover and conflicts, history (with
 * internal notes), and Decline / Approve. The note for the person, the internal note that only
 * managers see and "Ask a question" are in the same form, behind their own words.
 */
export async function ReviewRequestRow({
  r,
  failed,
  orgSlug,
  base,
  names,
  departmentNames,
  me,
  check,
}: {
  r: ReviewItem;
  /** Cover reads that failed: said so, never shown as none. */
  failed: { shifts: boolean; overlaps: boolean; busy: boolean };
  orgSlug: string;
  base: string;
  names: ReadonlyMap<string, string>;
  departmentNames: ReadonlyMap<string, string>;
  me: string;
  check?: LeaveCheck;
}) {
  const t = await getTranslations("requests");
  const tw = await getTranslations("rota.weekdays");
  const open = OPEN_STATUSES.includes(r.status);
  const depts = r.departmentIds.map((d) => departmentNames.get(d)).filter(Boolean);
  const week = r.startsOn ?? null;
  const more = (n: number) => (n > LISTED ? [t("review.more", { n: n - LISTED })] : []);
  const name = r.personName || t("review.someone");
  return (
    <div className="flex flex-col gap-2 px-5 py-4">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <p className="font-bold break-words">
            {name}
            {depts.length ? (
              <span className="text-muted-foreground font-normal"> · {depts.join(", ")}</span>
            ) : null}
          </p>
          <p className="tabular-nums">
            {kindText(r, t)} · {whenText(r, t, tw)}
          </p>
          {r.note ? (
            <p className="text-muted-foreground break-words">
              {t("review.theirNote", { note: r.note })}
            </p>
          ) : null}
          {r.status === "clarification_requested" && r.question ? (
            <p className="break-words">{t("review.asked", { question: r.question })}</p>
          ) : null}
        </div>
        <RequestStatus r={r} t={t} />
      </div>

      <dl className="flex flex-col gap-1 text-[15px]">
        <CoverLine name={t("review.shifts", { n: failed.shifts ? "–" : r.shifts.length })}>
          {r.shifts.length
            ? [...r.shifts.slice(0, LISTED).map(shiftText), ...more(r.shifts.length)].join(", ")
            : failed.shifts
              ? t("review.notLoaded")
              : t("review.noShifts")}
        </CoverLine>
        <CoverLine name={t("review.overlaps", { n: failed.overlaps ? "–" : r.overlaps.length })}>
          {r.overlaps.length
            ? [
                ...r.overlaps
                  .slice(0, LISTED)
                  .map(
                    (o) =>
                      `${o.name || t("review.someone")} ${span(o.startsOn, o.endsOn)} (${t(`status.${o.status as keyof typeof STATUS_TONE}`)})`,
                  ),
                ...more(r.overlaps.length),
              ].join(", ")
            : failed.overlaps
              ? t("review.notLoaded")
              : t("review.noOverlaps")}
        </CoverLine>
        <CoverLine name={t("review.busy", { n: failed.busy ? "–" : r.busy.length })}>
          {r.busy.length
            ? r.busy.map((d, i) => (
                <span
                  key={`${d.name}-${i}`}
                  className={d.kind === "blackout" ? "text-(--danger-text)" : undefined}
                >
                  {i ? ", " : ""}
                  {`${d.name} ${span(d.startsOn, d.endsOn)} (${t(`review.busyKinds.${d.kind}`)})`}
                </span>
              ))
            : failed.busy
              ? t("review.notLoaded")
              : t("review.notBusy")}
        </CoverLine>
      </dl>

      <div className="flex flex-wrap items-start gap-x-6 text-sm">
        <RequestHistory r={r} t={t} names={names} me={me} />
        {week ? (
          <Link
            href={`${base}/rota?week=${mondayOf(week)}`}
            className="text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline"
          >
            {t("review.openRota")}
          </Link>
        ) : null}
      </div>

      {open ? (
        <ActionForm action={decideRequest} className="gap-2">
          <input type="hidden" name="orgSlug" value={orgSlug} />
          <input type="hidden" name="kind" value={r.kind} />
          <input type="hidden" name="requestId" value={r.id} />
          <details>
            <summary className="text-accent-text inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold hover:underline">
              {t(r.status === "pending" ? "review.noteOrQuestion" : "review.addNote")}
              <span className="sr-only">, {name}</span>
            </summary>
            <div className="grid gap-4 pt-1 pb-2 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor={`note-${r.id}`}>{t("review.note")}</Label>
                <Textarea
                  id={`note-${r.id}`}
                  name="note"
                  maxLength={300}
                  rows={2}
                  aria-describedby={`note-${r.id}-hint`}
                />
                <p id={`note-${r.id}-hint`} className="text-muted-foreground text-sm">
                  {t("review.noteHint")}
                </p>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor={`internal-${r.id}`}>{t("review.internalNote")}</Label>
                <Textarea
                  id={`internal-${r.id}`}
                  name="internalNote"
                  maxLength={500}
                  rows={2}
                  aria-describedby={`internal-${r.id}-hint`}
                />
                <p id={`internal-${r.id}-hint`} className="text-muted-foreground text-sm">
                  {t("review.internalHint")}
                </p>
              </div>
              {r.status === "pending" ? (
                <SubmitButton
                  variant="secondary"
                  className="justify-self-start"
                  name="decision"
                  value="clarify"
                >
                  {t("review.ask")}
                </SubmitButton>
              ) : null}
            </div>
          </details>
          <LeaveCheckLines id={r.id} check={check} />
          <div className="flex flex-wrap gap-2">
            {(["decline", "approve"] as const).map((decision) => (
              <SubmitButton
                key={decision}
                variant={decision === "decline" ? "secondary" : "primary"}
                name="decision"
                value={decision}
              >
                <span>
                  {t(`review.${decision}`)}
                  <span className="sr-only">, {name}</span>
                </span>
              </SubmitButton>
            ))}
          </div>
        </ActionForm>
      ) : r.decisionNote ? (
        <p className="break-words">{t("row.managerNote", { note: r.decisionNote })}</p>
      ) : null}
    </div>
  );
}
