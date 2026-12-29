import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Label, Textarea } from "@/components/ui/form-controls";
import { formatDate } from "@/core/time";
import { leaveYearNote } from "@/modules/rota/entitlement";
import { canWithdraw, OPEN_STATUSES } from "../logic";
import type { RequestItem } from "../data";
import { respondClarification, withdrawRequest } from "../actions";
import { kindText, RequestHistory, RequestStatus, whenText } from "./request-parts";

/** One of the person's own requests: what, when, status, messages, answer, withdraw, history. */
export async function MyRequestRow({
  r,
  orgSlug,
  today,
  names,
  me,
  leaveYear,
}: {
  r: RequestItem;
  orgSlug: string;
  today: string;
  names: ReadonlyMap<string, string>;
  me: string;
  /** The current leave year, for someone with a holiday balance. */
  leaveYear?: { from: string; to: string } | null;
}) {
  const t = await getTranslations("requests");
  const tw = await getTranslations("rota.weekdays");
  const th = await getTranslations("holiday");
  const later =
    leaveYear &&
    r.kind === "leave" &&
    r.leaveKind === "annual_leave" &&
    r.startsOn &&
    r.endsOn &&
    (r.status === "approved" || OPEN_STATUSES.includes(r.status))
      ? leaveYearNote({ startsOn: r.startsOn, endsOn: r.endsOn }, leaveYear)
      : null;
  const withdrawable = canWithdraw(r, today);
  return (
    <li className="flex flex-col gap-1 px-5 py-3">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <p className="font-bold tabular-nums">{whenText(r, t, tw)}</p>
          <p className="text-muted-foreground text-[15px]">{kindText(r, t)}</p>
          {later ? (
            <p className="text-muted-foreground text-[15px]">
              {th(`countsIn.${later.part}`, { from: formatDate(later.from) })}
            </p>
          ) : null}
          {r.note ? (
            <p className="text-muted-foreground text-[15px] break-words">
              {t("row.yourNote", { note: r.note })}
            </p>
          ) : null}
          {r.decisionNote ? (
            <p className="text-[15px] break-words">
              {t(r.status === "declined" ? "row.declineReason" : "row.managerNote", {
                note: r.decisionNote,
              })}
            </p>
          ) : null}
          {r.recordedBy ? (
            <p className="text-muted-foreground text-[15px]">{t("row.recorded")}</p>
          ) : null}
        </div>
        <RequestStatus r={r} t={t} />
      </div>
      {r.status === "clarification_requested" ? (
        <div className="flex flex-col gap-3 py-2">
          <p className="break-words">
            <span className="font-semibold">{t("row.question")}</span> {r.question ?? ""}
          </p>
          <ActionForm action={respondClarification} className="gap-3">
            <input type="hidden" name="orgSlug" value={orgSlug} />
            <input type="hidden" name="kind" value={r.kind} />
            <input type="hidden" name="requestId" value={r.id} />
            <div className="flex flex-col gap-2">
              <Label htmlFor={`answer-${r.id}`}>{t("row.answer")}</Label>
              <Textarea id={`answer-${r.id}`} name="note" required maxLength={300} rows={2} />
            </div>
            <SubmitButton size="md" className="self-start">
              {t("row.sendAnswer")}
            </SubmitButton>
          </ActionForm>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <RequestHistory r={r} t={t} names={names} me={me} />
        {withdrawable ? (
          <ActionForm action={withdrawRequest} className="ml-auto">
            <input type="hidden" name="orgSlug" value={orgSlug} />
            <input type="hidden" name="kind" value={r.kind} />
            <input type="hidden" name="requestId" value={r.id} />
            <SubmitButton size="md" variant="secondary">
              {r.status === "approved"
                ? r.kind === "leave"
                  ? t("row.cancelLeave")
                  : t("row.endUnavailability")
                : t("row.withdraw")}
            </SubmitButton>
          </ActionForm>
        ) : null}
      </div>
    </li>
  );
}
