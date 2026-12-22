import { getTranslations } from "next-intl/server";
import { CheckCircle2, MessageCircleQuestion } from "lucide-react";
import Link from "@/components/ui/link";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Badge } from "@/components/ui/feedback";
import { Label, Textarea } from "@/components/ui/form-controls";
import { formatDate, isoToLondonLocal } from "@/core/time";
import { mondayOf } from "@/modules/rota/week";
import { OPEN_STATUSES, STATUS_TONE } from "../logic";
import type { ReviewItem } from "../data";
import { decideRequest } from "../actions";
import { RequestBadges, RequestHistory, whenText } from "./request-parts";

const span = (from: string, to: string) =>
  from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`;
const shiftText = (s: { startsAt: string; endsAt: string }) => {
  const a = isoToLondonLocal(s.startsAt);
  return `${formatDate(a.slice(0, 10))} ${a.slice(11, 16)}–${isoToLondonLocal(s.endsAt).slice(11, 16)}`;
};

/**
 * One request for a manager: who, what, the person's note, history (with internal notes),
 * cover and conflicts, and approve / decline / ask with a note for the person and an
 * internal note that only managers see.
 */
export async function ReviewRequestRow({
  r,
  failed,
  orgSlug,
  base,
  names,
  departmentNames,
  me,
}: {
  r: ReviewItem;
  /** Cover reads that failed: said so, never shown as none. */
  failed: { shifts: boolean; overlaps: boolean; busy: boolean };
  orgSlug: string;
  base: string;
  names: ReadonlyMap<string, string>;
  departmentNames: ReadonlyMap<string, string>;
  me: string;
}) {
  const t = await getTranslations("requests");
  const tw = await getTranslations("rota.weekdays");
  const open = OPEN_STATUSES.includes(r.status);
  const depts = r.departmentIds.map((d) => departmentNames.get(d)).filter(Boolean);
  const week = r.startsOn ?? null;
  return (
    <li className="flex flex-col gap-4 px-4 py-4">
      <div className="flex flex-col gap-1">
        <p className="font-semibold">
          {r.personName || t("review.someone")}
          {depts.length ? (
            <span className="text-muted-foreground font-normal"> · {depts.join(", ")}</span>
          ) : null}
        </p>
        <RequestBadges r={r} t={t} />
        <p className="text-sm font-semibold tabular-nums">{whenText(r, t, tw)}</p>
        {r.note ? (
          <p className="text-muted-foreground text-sm break-words">
            {t("review.theirNote", { note: r.note })}
          </p>
        ) : null}
        {r.status === "clarification_requested" && r.question ? (
          <p className="text-sm break-words">{t("review.asked", { question: r.question })}</p>
        ) : null}
      </div>

      <div className="grid gap-3 text-sm sm:grid-cols-3">
        <div className="flex flex-col gap-1">
          <h3 className="text-muted-foreground text-xs font-bold uppercase">
            {t("review.shifts", { n: failed.shifts ? "–" : r.shifts.length })}
          </h3>
          {r.shifts.length ? (
            <ul className="flex flex-col gap-0.5 tabular-nums">
              {r.shifts.slice(0, 6).map((s) => (
                <li key={s.id}>{shiftText(s)}</li>
              ))}
              {r.shifts.length > 6 ? (
                <li className="text-muted-foreground">
                  {t("review.more", { n: r.shifts.length - 6 })}
                </li>
              ) : null}
            </ul>
          ) : (
            <p className="text-muted-foreground">
              {failed.shifts ? t("review.notLoaded") : t("review.noShifts")}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <h3 className="text-muted-foreground text-xs font-bold uppercase">
            {t("review.overlaps", { n: failed.overlaps ? "–" : r.overlaps.length })}
          </h3>
          {r.overlaps.length ? (
            <ul className="flex flex-col gap-1">
              {r.overlaps.slice(0, 6).map((o) => (
                <li key={o.id} className="flex flex-wrap items-center gap-x-2">
                  <span>{o.name || t("review.someone")}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {span(o.startsOn, o.endsOn)}
                  </span>
                  <Badge tone={STATUS_TONE[o.status as keyof typeof STATUS_TONE] ?? "neutral"}>
                    {t(`status.${o.status as keyof typeof STATUS_TONE}`)}
                  </Badge>
                </li>
              ))}
              {r.overlaps.length > 6 ? (
                <li className="text-muted-foreground">
                  {t("review.more", { n: r.overlaps.length - 6 })}
                </li>
              ) : null}
            </ul>
          ) : (
            <p className="text-muted-foreground">
              {failed.overlaps ? t("review.notLoaded") : t("review.noOverlaps")}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <h3 className="text-muted-foreground text-xs font-bold uppercase">
            {t("review.busy", { n: failed.busy ? "–" : r.busy.length })}
          </h3>
          {r.busy.length ? (
            <ul className="flex flex-col gap-1">
              {r.busy.map((d, i) => (
                <li key={`${d.name}-${i}`} className="flex flex-wrap items-center gap-x-2">
                  <span>{d.name}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {span(d.startsOn, d.endsOn)}
                  </span>
                  <Badge tone={d.kind === "blackout" ? "danger" : "neutral"}>
                    {t(`review.busyKinds.${d.kind}`)}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">
              {failed.busy ? t("review.notLoaded") : t("review.notBusy")}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <RequestHistory r={r} t={t} names={names} me={me} />
        {week ? (
          <Link
            href={`${base}/rota?week=${mondayOf(week)}`}
            className="bg-surface-muted text-primary hover:bg-tint ml-auto inline-flex min-h-11 items-center rounded-full px-3.5 text-sm font-semibold sm:min-h-9"
          >
            {t("review.openRota")}
          </Link>
        ) : null}
      </div>

      {open ? (
        <ActionForm action={decideRequest} className="gap-3">
          <input type="hidden" name="orgSlug" value={orgSlug} />
          <input type="hidden" name="kind" value={r.kind} />
          <input type="hidden" name="requestId" value={r.id} />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor={`note-${r.id}`}>{t("review.note")}</Label>
              <Textarea
                id={`note-${r.id}`}
                name="note"
                maxLength={300}
                rows={2}
                aria-describedby={`note-${r.id}-hint`}
              />
              <p id={`note-${r.id}-hint`} className="text-muted-foreground text-xs">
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
              <p id={`internal-${r.id}-hint`} className="text-muted-foreground text-xs">
                {t("review.internalHint")}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <SubmitButton size="md" name="decision" value="approve">
              <CheckCircle2 aria-hidden />
              {t("review.approve")}
            </SubmitButton>
            <SubmitButton size="md" variant="secondary" name="decision" value="decline">
              {t("review.decline")}
            </SubmitButton>
            {r.status === "pending" ? (
              <SubmitButton size="md" variant="ghost" name="decision" value="clarify">
                <MessageCircleQuestion aria-hidden />
                {t("review.ask")}
              </SubmitButton>
            ) : null}
          </div>
        </ActionForm>
      ) : r.decisionNote ? (
        <p className="text-sm break-words">{t("row.managerNote", { note: r.decisionNote })}</p>
      ) : null}
    </li>
  );
}
