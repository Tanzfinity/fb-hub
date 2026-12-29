import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { formatPence } from "@/core/money";
import { formatDate } from "@/core/time";
import { makePayRun } from "../pay-run-actions";
import { extrasCount, fileInUse, type PayRunItem, type PayWaiting } from "../pay-run";

/** "3 bonuses, £600.00 and 18 tips shares, £1,840.00". */
export async function extrasWords(w: PayWaiting) {
  const t = await getTranslations("hr.payRun");
  const parts = [
    w.bonuses ? t("bonuses", { n: w.bonuses, amount: formatPence(w.bonus_pence) }) : "",
    w.tips ? t("shares", { n: w.tips, amount: formatPence(w.tips_pence) }) : "",
  ].filter(Boolean);
  return parts.length === 2 ? t("and", { a: parts[0]!, b: parts[1]! }) : (parts[0] ?? "");
}

/** Makes the payroll file of a period that is ready, or makes it again. Nothing is shown as "none" when a read failed. */
export async function MakeFile({
  orgSlug,
  from,
  to,
  loc,
  runs,
  waiting,
  overlaps,
}: {
  orgSlug: string;
  from: string;
  to: string;
  loc: string;
  runs: PayRunItem[] | null;
  waiting: PayWaiting | null;
  /** Another file in use has some of the same people and days; null: that couldn't be read. */
  overlaps: boolean | null;
}) {
  const t = await getTranslations("hr.payRun");
  if (!runs || !waiting || overlaps === null) return <Alert tone="danger">{t("failed")}</Alert>;
  const now = fileInUse(runs, from, to, loc);
  return (
    <section aria-labelledby="make-title" className="flex flex-col gap-3">
      <h3 id="make-title" className="font-semibold">
        {t("forPeriod")}
      </h3>
      {now ? <p>{t("inUse", { date: formatDate(now.made_at) })}</p> : null}
      {extrasCount(waiting) ? <p>{t("willTake", { what: await extrasWords(waiting) })}</p> : null}
      <ActionForm action={makePayRun}>
        <input type="hidden" name="orgSlug" value={orgSlug} />
        <input type="hidden" name="from" value={from} />
        <input type="hidden" name="to" value={to} />
        <input type="hidden" name="location" value={loc} />
        <input type="hidden" name="seen" value={now?.id ?? ""} />
        <input
          type="hidden"
          name="asked"
          value={(overlaps ? 1 : 0) + (now?.downloaded_at ? 1 : 0)}
        />
        {now?.downloaded_at ? (
          <CheckboxTile
            name="sure"
            value="notPaid"
            label={t("notPaidBefore", { date: formatDate(now.downloaded_at) })}
            className="self-start max-md:w-full"
          />
        ) : null}
        {overlaps ? (
          <>
            <Alert tone="warning" live={false}>
              {t("alsoIn")}
            </Alert>
            <CheckboxTile
              name="sure"
              value="once"
              label={t("paidOnce")}
              className="self-start max-md:w-full"
            />
          </>
        ) : null}
        <SubmitButton className="self-start max-md:w-full" variant={now ? "secondary" : "primary"}>
          {now ? t("makeAgain") : t("make")}
        </SubmitButton>
      </ActionForm>
    </section>
  );
}

/** Every payroll file that was made, newest first. */
export async function KeptFiles({ base, runs }: { base: string; runs: PayRunItem[] | null }) {
  const t = await getTranslations("hr.payRun");
  const tc = await getTranslations("common");
  if (!runs) return <Alert tone="danger">{t("failed")}</Alert>;
  return (
    <div className="flex flex-col gap-3">
      {runs.some((r) => r.overlaps) ? (
        <Alert tone="warning" title={t("overlaps")} live={false}>
          {t("overlapsHint")}
        </Alert>
      ) : null}
      <ListRows title={t("kept")} count={runs.length}>
        {runs.length ? (
          runs.map((r) => (
            <ListRow
              key={r.id}
              href={`${base}/file/${r.id}`}
              linkProps={{ prefetch: false }}
              title={`${t("period", { from: formatDate(r.from), to: formatDate(r.to) })}, ${
                r.location ?? t(r.mine ? "yourProperties" : "all")
              }`}
              meta={[
                r.made_by
                  ? t("madeBy", { name: r.made_by, date: formatDate(r.made_at) })
                  : t("madeOn", { date: formatDate(r.made_at) }),
                t("people", { n: r.people }),
                r.bonus_pence ? t("bonusSum", { amount: formatPence(r.bonus_pence) }) : "",
                r.tips_pence ? t("tipsSum", { amount: formatPence(r.tips_pence) }) : "",
              ]
                .filter(Boolean)
                .join(" · ")}
              status={
                r.overlaps
                  ? { label: t("overlaps"), tone: "warning" }
                  : {
                      label: t(`states.${r.state}`),
                      tone: r.state === "made" ? "success" : "neutral",
                    }
              }
              word={tc("openRow")}
              fullTitle
              phoneFit
            />
          ))
        ) : (
          <EmptyState title={t("none")} />
        )}
      </ListRows>
    </div>
  );
}
