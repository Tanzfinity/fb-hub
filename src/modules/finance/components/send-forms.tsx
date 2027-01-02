"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input } from "@/components/ui/form-controls";
import { formatPence } from "@/core/money";
import { formatDate } from "@/core/time";
import type { CompanyLink } from "../links";
import { answerSend, closeSend, lookedAtSend, saveLinkSend, sendBills } from "../send-actions";
import type { ToSend } from "../sends";
import { FreshForm } from "./fresh-form";
import { Choices } from "./setup-forms";

const Hidden = ({ values }: { values: Record<string, string> }) =>
  Object.entries(values).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);

/** "Send to Xero", or "Send again". */
export function SendBillButton({
  orgSlug,
  bill,
  again = false,
}: {
  orgSlug: string;
  bill: string;
  again?: boolean;
}) {
  const t = useTranslations("finance.sends");
  return (
    <ActionForm action={sendBills}>
      <Hidden values={{ orgSlug, bill }} />
      <SubmitButton size="md" className="self-start">
        {t(again ? "again" : "send")}
      </SubmitButton>
    </ActionForm>
  );
}

/** One question with its answers. `value` of each answer: what it is about, and which. */
export function SendAnswerForm({
  orgSlug,
  bill,
  seen,
  legend,
  options,
}: {
  orgSlug: string;
  bill: string;
  seen: string;
  legend: string;
  options: { value: string; label: string; hint?: string }[];
}) {
  const t = useTranslations("finance.sends");
  return (
    <FreshForm action={answerSend} className="gap-4">
      <Hidden values={{ orgSlug, bill, seen }} />
      <Choices name="answer" legend={legend} options={options} className="max-w-xl" />
      <SubmitButton size="md" className="self-start">
        {t("saveAnswer")}
      </SubmitButton>
    </FreshForm>
  );
}

export function CloseSendButton({
  orgSlug,
  bill,
  seen,
  label,
}: {
  orgSlug: string;
  bill: string;
  seen: string;
  label: string;
}) {
  return (
    <FreshForm action={closeSend}>
      <Hidden values={{ orgSlug, bill, seen }} />
      <SubmitButton size="md" variant="secondary" className="self-start">
        {label}
      </SubmitButton>
    </FreshForm>
  );
}

export function LookedButton({
  orgSlug,
  bill,
  kind,
  stamp,
  about,
}: {
  orgSlug: string;
  bill: string;
  kind: string;
  stamp: string;
  /** For somebody who hears the page: which of several. */
  about: string;
}) {
  const t = useTranslations("finance.sends");
  return (
    <FreshForm action={lookedAtSend}>
      <Hidden values={{ orgSlug, bill, kind, stamp }} />
      <SubmitButton size="md" variant="secondary" className="self-start">
        {t("lookedAction")}
        <span className="sr-only">, {about}</span>
      </SubmitButton>
    </FreshForm>
  );
}

/** Bills that go only when a person says so: ticked, and sent together. */
export function SendManyForm({ orgSlug, bills }: { orgSlug: string; bills: ToSend[] }) {
  const t = useTranslations("finance.sends");
  const [ticked, setTicked] = useState<string[]>([]);
  // as many as somebody can look through, and as one answer of Xero can be waited for
  const first = bills.slice(0, 20);
  const all = first.every((b) => ticked.includes(b.bill_id));
  const box = "accent-primary size-5 shrink-0";
  return (
    <ActionForm action={sendBills} onSuccess={() => setTicked([])} className="gap-3">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      {ticked.map((id) => (
        <input key={id} type="hidden" name="bill" value={id} />
      ))}
      {first.length > 1 ? (
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
          <input
            type="checkbox"
            className={box}
            checked={all}
            data-controlled={all}
            onChange={(e) => setTicked(e.target.checked ? first.map((b) => b.bill_id) : [])}
          />
          {t("tickAll")}
        </label>
      ) : null}
      <ul className="divide-border border-border divide-y border-y">
        {first.map((b) => {
          const on = ticked.includes(b.bill_id);
          return (
            <li key={b.bill_id}>
              <label className="flex min-h-14 cursor-pointer items-center gap-3 py-2">
                <input
                  type="checkbox"
                  className={box}
                  checked={on}
                  data-controlled={on}
                  onChange={(e) =>
                    setTicked(
                      e.target.checked
                        ? [...ticked, b.bill_id]
                        : ticked.filter((id) => id !== b.bill_id),
                    )
                  }
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold break-words">{b.supplier}</span>
                  <span className="text-muted-foreground block text-sm break-words">
                    {[b.number, formatDate(b.bill_date)].filter(Boolean).join(", ")}
                  </span>
                </span>
                <span className="font-semibold tabular-nums">
                  {formatPence(b.credit ? -b.total_here : b.total_here)}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {bills.length > first.length ? (
        <p className="text-muted-foreground text-sm">{t("moreLater", { n: first.length })}</p>
      ) : null}
      <SubmitButton size="md" className="self-start" disabled={ticked.length === 0}>
        {t("sendMany", { n: ticked.length })}
      </SubmitButton>
    </ActionForm>
  );
}

/** In set-up: do approved bills go to Xero, and from which day. */
export function LinkSendForm({
  orgSlug,
  link,
  name,
  today,
}: {
  orgSlug: string;
  link: CompanyLink;
  name: string;
  today: string;
}) {
  const t = useTranslations("finance.links.send");
  const is = link.can_send ? "yes" : "no";
  const [chosen, setChosen] = useState<string>(is);
  return (
    <FreshForm action={saveLinkSend} className="gap-4">
      <Hidden values={{ orgSlug, link: link.id, seen: link.seen }} />
      <div
        onChange={(e) => {
          const box = e.target as unknown as HTMLInputElement;
          if (box.name === "send") setChosen(box.value);
        }}
      >
        <Choices
          name="send"
          legend={`${t("which")} ${name}`}
          value={is}
          options={[
            { value: "no", label: t("no"), hint: t("noHint") },
            { value: "yes", label: t("yes"), hint: t("yesHint") },
          ]}
        />
      </div>
      {chosen === "yes" ? (
        <Field id={`send-from-${link.id}`} label={t("from")} hint={t("fromHint")}>
          <Input
            type="date"
            name="from"
            required
            className="max-w-56"
            defaultValue={link.send_from ?? today}
          />
        </Field>
      ) : null}
      <SubmitButton size="md" variant="secondary" className="self-start">
        {t("save")}
        <span className="sr-only">
          , {t("title")}, {name}
        </span>
      </SubmitButton>
    </FreshForm>
  );
}
