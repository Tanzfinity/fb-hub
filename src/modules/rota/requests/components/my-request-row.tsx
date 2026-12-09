import { getTranslations } from "next-intl/server";
import { MessageCircleQuestion } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Label, Textarea } from "@/components/ui/form-controls";
import { canWithdraw } from "../logic";
import type { RequestItem } from "../data";
import { respondClarification, withdrawRequest } from "../actions";
import { RequestBadges, RequestHistory, whenText } from "./request-parts";

/** One of the person's own requests: what, when, status, messages, answer, withdraw, history. */
export async function MyRequestRow({
  r,
  orgSlug,
  today,
  names,
  me,
}: {
  r: RequestItem;
  orgSlug: string;
  today: string;
  names: ReadonlyMap<string, string>;
  me: string;
}) {
  const t = await getTranslations("requests");
  const tw = await getTranslations("rota.weekdays");
  const withdrawable = canWithdraw(r, today);
  return (
    <li className="flex flex-col gap-3 px-4 py-4">
      <div className="flex flex-col gap-1">
        <RequestBadges r={r} t={t} />
        <p className="font-semibold tabular-nums">{whenText(r, t, tw)}</p>
        {r.note ? (
          <p className="text-muted-foreground text-sm break-words">
            {t("row.yourNote", { note: r.note })}
          </p>
        ) : null}
        {r.decisionNote ? (
          <p className="text-sm break-words">{t("row.managerNote", { note: r.decisionNote })}</p>
        ) : null}
        {r.recordedBy ? <p className="text-muted-foreground text-xs">{t("row.recorded")}</p> : null}
      </div>
      {r.status === "clarification_requested" ? (
        <div className="bg-surface-muted flex flex-col gap-3 rounded-md p-3">
          <p className="flex items-start gap-2 text-sm">
            <MessageCircleQuestion className="text-info mt-0.5 size-4 shrink-0" aria-hidden />
            <span className="break-words">
              <span className="font-semibold">{t("row.question")}</span> {r.question ?? ""}
            </span>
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
