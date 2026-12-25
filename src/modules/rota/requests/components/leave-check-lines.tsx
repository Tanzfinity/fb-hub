import { getTranslations } from "next-intl/server";
import { Label, Select } from "@/components/ui/form-controls";
import { formatDate, isoToLondonLocal } from "@/core/time";
import { cn } from "@/lib/utils";
import type { LeaveCheck } from "../leave-check";

const LISTED = 3;

/**
 * Inside a decision form, before Approve: the holiday left after this leave (said plainly when it
 * goes below zero; never a block) and, when published shifts clash, what to do with them.
 */
export async function LeaveCheckLines({ id, check }: { id: string; check?: LeaveCheck }) {
  const t = await getTranslations("requests.check");
  if (!check) return null;
  const { shifts, elsewhere, allowance, allowanceFailed } = check;
  const amount =
    allowance?.state === "left"
      ? allowance.days !== null
        ? t("days", { n: Math.abs(allowance.days) })
        : t("hours", { n: Math.abs(allowance.hours) })
      : "";
  const below = allowance?.state === "left" && allowance.hours < 0;
  const line = allowanceFailed
    ? t("allowanceFailed")
    : allowance?.state === "next_year"
      ? t("nextYear")
      : allowance
        ? t(below ? "below" : "left", { amount })
        : null;
  if (!line && !elsewhere && shifts?.length === 0) return null;
  return (
    <div className="flex basis-full flex-col gap-2 text-sm">
      {line ? <p className={cn(below && "font-bold text-(--danger-text)")}>{line}</p> : null}
      {shifts === null ? <p>{t("shiftsFailed")}</p> : null}
      {shifts?.length ? (
        <div className="flex flex-col gap-1">
          <Label htmlFor={`overlap-${id}`}>{t("shifts", { n: shifts.length })}</Label>
          <p className="text-muted-foreground tabular-nums" id={`overlap-${id}-list`}>
            {[
              ...shifts.slice(0, LISTED).map((s) => {
                const a = isoToLondonLocal(s.startsAt);
                return `${formatDate(a.slice(0, 10))} ${a.slice(11, 16)}–${isoToLondonLocal(s.endsAt).slice(11, 16)}`;
              }),
              ...(shifts.length > LISTED ? [t("more", { n: shifts.length - LISTED })] : []),
            ].join(", ")}
          </p>
          <Select
            id={`overlap-${id}`}
            name="overlap"
            defaultValue="keep"
            aria-describedby={`overlap-${id}-list`}
          >
            <option value="keep">{t("keep")}</option>
            <option value="vacate">{t("vacate")}</option>
          </Select>
        </div>
      ) : null}
      {elsewhere ? <p>{t("elsewhere", { n: elsewhere })}</p> : null}
    </div>
  );
}
