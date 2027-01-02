// The deposit of a booking that didn't happen: given back (a refund, in the payments) or kept (events.invoices).
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input } from "@/components/ui/form-controls";
import { OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { displayName } from "@/core/people";
import { formatDate } from "@/core/time";
import { keepDeposit, takeBackKept } from "../actions";
import type { DepositAnswers } from "../data";

export async function KeptBox({
  orgSlug,
  invoiceId,
  answers,
  people,
  today,
}: {
  orgSlug: string;
  invoiceId: string;
  answers: DepositAnswers;
  people: { userId: string; name: string }[];
  today: string;
}) {
  const t = await getTranslations("events.invoices.kept");
  const tp = await getTranslations("events.invoices.payments");
  const left = answers.left_pence ?? 0;
  if (!left && !answers.kept.length) return null;
  return (
    <TintBox
      heading="h2"
      tone="cream"
      title={t("title")}
      description={
        left
          ? t("waiting", { amount: formatPence(left) })
          : t(answers.left_pence === null ? "off" : "none")
      }
    >
      <OpenRows>
        {answers.kept.map((k) => {
          const title = t("row", { amount: formatPence(k.pence) });
          const meta = `${formatDate(k.day)} · ${
            k.taken_back_at
              ? t("takenBackMeta", {
                  date: formatDate(k.taken_back_at),
                  name: displayName(people, k.taken_back_by),
                })
              : tp("by", { name: displayName(people, k.by) })
          }`;
          return k.taken_back_at ? (
            <div key={k.id} className="flex items-start justify-between gap-4 px-5 py-2.5">
              <div className="min-w-0">
                <p className="line-through">{title}</p>
                <p className="text-muted-foreground text-sm">{meta}</p>
              </div>
              <p className="text-muted-foreground shrink-0">{t("takenBackWord")}</p>
            </div>
          ) : (
            <OpenRow key={k.id} title={title} meta={meta} word={t("takeBack")}>
              <ActionForm action={takeBackKept}>
                <input type="hidden" name="orgSlug" value={orgSlug} />
                <input type="hidden" name="keptId" value={k.id} />
                <p className="text-muted-foreground text-sm">{t("takeBackMeta")}</p>
                <SubmitButton size="sm" variant="destructive" className="self-start">
                  {t("takeBackButton")}
                </SubmitButton>
              </ActionForm>
            </OpenRow>
          );
        })}
        {left ? (
          <OpenRow title={t("keep")} meta={t("keepMeta")}>
            <ActionForm action={keepDeposit}>
              <input type="hidden" name="orgSlug" value={orgSlug} />
              <input type="hidden" name="invoiceId" value={invoiceId} />
              <input type="hidden" name="seen" value={left} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="inv-keep-amount" label={t("amount")}>
                  <Input
                    name="amount"
                    inputMode="decimal"
                    required
                    maxLength={20}
                    defaultValue={(left / 100).toFixed(2)}
                  />
                </Field>
                <Field id="inv-keep-on" label={t("on")}>
                  <Input name="keptOn" type="date" required max={today} defaultValue={today} />
                </Field>
              </div>
              <SubmitButton size="sm" className="self-start">
                {t("save")}
              </SubmitButton>
            </ActionForm>
          </OpenRow>
        ) : null}
      </OpenRows>
    </TintBox>
  );
}
