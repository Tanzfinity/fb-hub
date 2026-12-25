import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input, Label } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { mondayOf } from "@/modules/rota/week";
import { decideRequest } from "../actions";
import type { LeaveCheck } from "../leave-check";
import { LeaveCheckLines } from "./leave-check-lines";

type Request = { id: string; membershipId: string; startsOn: string; note: string | null };

function Fields({ orgSlug, id }: { orgSlug: string; id: string }) {
  return (
    <>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="kind" value="leave" />
      <input type="hidden" name="requestId" value={id} />
    </>
  );
}

/** Decline and Approve on a My work row. The same action and fields as the full form. */
export async function LeaveQuickDecision({
  orgSlug,
  id,
  name,
  check,
}: {
  orgSlug: string;
  id: string;
  /** Clashing shifts and the holiday left, shown before Approve (loadLeaveChecks). */
  check?: LeaveCheck;
  /** Read out after each button, so they are not all just "Approve". */
  name: string;
}) {
  const t = await getTranslations("approvals");
  return (
    <ActionForm
      action={decideRequest}
      className="flex-row flex-wrap gap-2.5 px-4 pt-1 pb-4 md:max-w-md md:justify-end md:gap-2 md:p-0 md:text-right *:[[role=alert]]:basis-full"
    >
      <Fields orgSlug={orgSlug} id={id} />
      <LeaveCheckLines id={`q-${id}`} check={check} />
      {(["decline", "approve"] as const).map((decision) => (
        <SubmitButton
          key={decision}
          size="md"
          variant={decision === "decline" ? "secondary" : "primary"}
          className="flex-1 md:flex-none"
          name="decision"
          value={decision}
        >
          <span>
            {t(decision === "decline" ? "declineLeave" : "approveLeave")}
            <span className="sr-only">, {name}</span>
          </span>
        </SubmitButton>
      ))}
    </ActionForm>
  );
}

/** The whole decision: the person's note, that week's rota, a note back, or a question. */
export async function LeaveDecision({
  orgSlug,
  request,
  check,
}: {
  orgSlug: string;
  request: Request;
  check?: LeaveCheck;
}) {
  const t = await getTranslations("approvals");
  const tr = await getTranslations("requests");
  const base = `/app/${orgSlug}`;
  const link =
    "text-accent-text inline-flex min-h-11 items-center text-sm font-semibold hover:underline";
  return (
    <>
      <div>
        {request.note ? <p className="text-muted-foreground text-sm">{request.note}</p> : null}
        <span className="flex flex-wrap gap-x-6">
          <Link href={`${base}/rota?week=${mondayOf(request.startsOn)}`} className={link}>
            {t("openRota")}
          </Link>
          <Link href={`${base}/approvals/requests?person=${request.membershipId}`} className={link}>
            {tr("review.link")}
          </Link>
        </span>
      </div>
      <ActionForm action={decideRequest} className="flex-row flex-wrap items-end gap-3">
        <Fields orgSlug={orgSlug} id={request.id} />
        <LeaveCheckLines id={request.id} check={check} />
        <div className="flex min-w-56 flex-1 flex-col gap-1">
          <Label htmlFor={`leave-note-${request.id}`}>{t("decisionNote")}</Label>
          <Input id={`leave-note-${request.id}`} name="note" maxLength={300} />
        </div>
        <SubmitButton name="decision" value="approve">
          {t("approveLeave")}
        </SubmitButton>
        <SubmitButton variant="secondary" name="decision" value="decline">
          {t("declineLeave")}
        </SubmitButton>
        <SubmitButton variant="ghost" name="decision" value="clarify">
          {tr("review.ask")}
        </SubmitButton>
      </ActionForm>
    </>
  );
}
