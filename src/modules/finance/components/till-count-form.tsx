"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { useNotice } from "@/components/forms/notices";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Label } from "@/components/ui/form-controls";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { handInCount } from "../count-actions";
import { countOutbox, type CountEntry } from "../count-outbox";
import { parsePounds, penceToInput } from "../money";
import {
  countTotal,
  NOTES,
  parseNotes,
  readCount,
  type Box,
  type MyTill,
  type TypedCount,
} from "../till-count";
import { PoundsInput } from "./cost-fields";

const start = (till: MyTill): TypedCount => {
  const m = till.mine;
  const note = (n: string) => (m ? String(m.notes[n] ?? 0) : "");
  return {
    notes: { "5000": note("5000"), "2000": note("2000"), "1000": note("1000"), "500": note("500") },
    coins: m ? penceToInput(m.coins_pence) : "",
    card: m ? penceToInput(m.card_pence) : "",
    paidOut: m?.paid_out.length
      ? m.paid_out.map((p) => ({ what: p.what, amount: penceToInput(p.pence) }))
      : [],
    reason: m?.reason ?? "",
  };
};

/** One till, counted on a phone. Nothing here says what was sold: only what this person has typed. */
export function TillCountForm({
  orgSlug,
  userId,
  day,
  till,
  back,
}: {
  orgSlug: string;
  userId: string;
  day: string;
  till: MyTill;
  /** The list of tills. */
  back: string;
}) {
  const t = useTranslations("finance.close.count");
  const router = useRouter();
  const notice = useNotice();
  const [typed, setTyped] = useState(() => start(till));
  const [wrong, setWrong] = useState<Box | null>(null);
  const [empty, setEmpty] = useState<Box[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [kept, setKept] = useState(false);
  const [pending, startTransition] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  // One number for this count, however often it is sent.
  const [clientId, setClientId] = useState(() => crypto.randomUUID());
  const change = (next: Partial<TypedCount>) => {
    setTyped((v) => ({ ...v, ...next }));
    setEmpty([]);
    setError(null);
    setWrong(null);
    setClientId(crypto.randomUUID());
  };

  const coins = parsePounds(typed.coins);
  const { counted } = countTotal({
    // While counting, an empty box adds nothing yet; handing in asks about it.
    notes: {
      "5000": parseNotes(typed.notes["5000"]) ?? 0,
      "2000": parseNotes(typed.notes["2000"]) ?? 0,
      "1000": parseNotes(typed.notes["1000"]) ?? 0,
      "500": parseNotes(typed.notes["500"]) ?? 0,
    },
    coins: coins.ok ? (coins.pence ?? 0) : 0,
    float: till.float_pence,
  });
  const boxName = (b: Box) =>
    b === "coins" || b === "card" || b === "paidOut"
      ? t(`boxes.${b}`)
      : t("notes", { amount: Number(b) / 100 });

  function handIn(emptyIsNone: boolean) {
    const read = readCount(typed, emptyIsNone);
    if (!read.ok) {
      setWrong(read.wrong);
      form.current?.querySelector<HTMLInputElement>(`[data-box="${read.wrong}"]`)?.focus();
      return;
    }
    if (!read.payload) return setEmpty(read.empty);
    const entry: CountEntry = {
      clientId,
      orgSlug,
      till: till.id,
      tillName: till.name,
      day,
      countedAt: new Date().toISOString(),
      payload: read.payload,
    };
    const keep = () => {
      countOutbox.add(userId, entry);
      // Another page can't open without a connection, so this one says it.
      setKept(true);
    };
    if (!navigator.onLine) return keep();
    startTransition(async () => {
      try {
        const result = await handInCount(entry);
        if (result.status === "error" && result.retry) return keep();
        if (result.status === "error") return setError(result.message ?? null);
        notice?.(result.message ?? t("handedIn"));
        router.push(back);
      } catch {
        keep();
      }
    });
  }

  const wrongFor = (b: Box) =>
    wrong === b
      ? t(
          b === "paidOut"
            ? "wrong.paidOut"
            : b === "coins" || b === "card"
              ? "wrong.amount"
              : "wrong.notes",
        )
      : undefined;
  if (kept)
    return (
      <div role="status" className="flex max-w-2xl flex-col items-start gap-4">
        <Alert tone="info" title={t("counted") + " " + formatPence(counted ?? 0)}>
          {t("kept")}
        </Alert>
      </div>
    );
  return (
    <form
      ref={form}
      noValidate
      className="flex max-w-2xl flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        handIn(false);
      }}
    >
      <TintBox
        heading="h2"
        tone="mauve"
        title={t("drawer")}
        count={
          till.float_pence ? t("withFloat", { amount: formatPence(till.float_pence) }) : undefined
        }
        description={
          till.expected_pence === undefined
            ? undefined
            : t("expected", { amount: formatPence(till.expected_pence) })
        }
      >
        <div className="divide-border border-border divide-y border-t">
          {NOTES.map((n) => {
            const many = parseNotes(typed.notes[n]);
            return (
              <div
                key={n}
                className="grid grid-cols-[1fr_5.5rem_5.5rem] items-center gap-2 px-5 py-2"
              >
                <Label htmlFor={`count-${n}`} className="whitespace-nowrap">
                  {t("notes", { amount: Number(n) / 100 })}
                </Label>
                <Input
                  id={`count-${n}`}
                  data-box={n}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={6}
                  className="text-right text-lg"
                  value={typed.notes[n]}
                  aria-invalid={wrong === n || undefined}
                  aria-describedby={wrong === n ? `count-${n}-wrong` : undefined}
                  onChange={(e) => change({ notes: { ...typed.notes, [n]: e.target.value } })}
                />
                <span className="text-right font-semibold tabular-nums">
                  {many ? formatPence(many * Number(n)) : ""}
                </span>
                {wrong === n ? (
                  <p
                    id={`count-${n}-wrong`}
                    role="alert"
                    className="text-danger-text col-span-3 text-sm"
                  >
                    {wrongFor(n)}
                  </p>
                ) : null}
              </div>
            );
          })}
          <div className="px-5 py-3">
            <Field
              id="count-coins"
              label={t("boxes.coins")}
              hint={t("coinsHint")}
              error={wrongFor("coins")}
            >
              <PoundsInput
                data-box="coins"
                className="text-lg"
                value={typed.coins}
                onChange={(e) => change({ coins: e.target.value })}
              />
            </Field>
          </div>
          <p className="flex items-baseline justify-between gap-4 px-5 py-4">
            <span className="font-bold">{t("counted")}</span>
            <output className="text-2xl font-bold tabular-nums" aria-live="polite">
              {formatPence(counted ?? 0)}
            </output>
          </p>
        </div>
      </TintBox>

      <TintBox heading="h2" tone="peach" title={t("cardTitle")}>
        <BoxBody>
          <Field
            id="count-card"
            label={t("boxes.card")}
            hint={t("cardHint")}
            error={wrongFor("card")}
          >
            <PoundsInput
              data-box="card"
              className="text-lg"
              value={typed.card}
              onChange={(e) => change({ card: e.target.value })}
            />
          </Field>
        </BoxBody>
      </TintBox>

      <TintBox heading="h2" tone="cream" title={t("boxes.paidOut")}>
        <BoxBody>
          <p>{t("paidOutHint")}</p>
          {typed.paidOut.map((line, i) => {
            const set = (next: Partial<typeof line>) =>
              change({ paidOut: typed.paidOut.map((x, j) => (j === i ? { ...x, ...next } : x)) });
            return (
              <fieldset key={i} className="grid gap-3 sm:grid-cols-[1fr_9rem_auto] sm:items-end">
                <legend className="sr-only">{t("line", { n: i + 1 })}</legend>
                <Field id={`paid-${i}-what`} label={t("what")}>
                  <Input
                    data-box="paidOut"
                    maxLength={120}
                    autoComplete="off"
                    value={line.what}
                    onChange={(e) => set({ what: e.target.value })}
                  />
                </Field>
                <Field id={`paid-${i}-amount`} label={t("amount")}>
                  <PoundsInput
                    value={line.amount}
                    onChange={(e) => set({ amount: e.target.value })}
                  />
                </Field>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => change({ paidOut: typed.paidOut.filter((_, j) => j !== i) })}
                >
                  {t("remove")}
                  <span className="sr-only">{line.what}</span>
                </Button>
              </fieldset>
            );
          })}
          {wrong === "paidOut" ? (
            <p role="alert" className="text-danger-text text-sm">
              {wrongFor("paidOut")}
            </p>
          ) : null}
          {typed.paidOut.length < 30 ? (
            <Button
              type="button"
              variant="secondary"
              className="self-start"
              onClick={() => change({ paidOut: [...typed.paidOut, { what: "", amount: "" }] })}
            >
              {t("addLine")}
            </Button>
          ) : null}
        </BoxBody>
      </TintBox>

      <Field id="count-reason" label={t("note")} hint={t("noteHint")}>
        <Input
          maxLength={500}
          autoComplete="off"
          value={typed.reason}
          onChange={(e) => change({ reason: e.target.value })}
        />
      </Field>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {empty.length ? (
        <Alert tone="warning" title={t("emptyTitle", { boxes: empty.map(boxName).join(", ") })}>
          <span className="flex flex-col items-start gap-3">
            {t(empty.includes("card") ? "emptyCard" : "emptyBody")}
            <Button type="button" disabled={pending} onClick={() => handIn(true)}>
              {t("none")}
            </Button>
          </span>
        </Alert>
      ) : null}
      <Button type="submit" size="lg" disabled={pending} className="w-full sm:w-auto sm:self-start">
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {t(till.counted ? "handInAgain" : "handIn")}
      </Button>
    </form>
  );
}

/** Counts that wait on this phone: sent when the connection is back. */
export function WaitingCounts({
  userId,
  back,
}: {
  userId: string;
  /** Where to go once they are sent, from the page of one till. */
  back?: string;
}) {
  const t = useTranslations("finance.close.count");
  const router = useRouter();
  const notice = useNotice();
  const [waiting, setWaiting] = useState(0);
  const [refused, setRefused] = useState<{ name: string; why: string }[]>([]);

  useEffect(() => {
    let gone = false;
    const send = async () => {
      const show = () => !gone && setWaiting(countOutbox.read(userId).length);
      show();
      if (!navigator.onLine || !countOutbox.read(userId).length) return;
      const result = await countOutbox.flush(userId, async (entry) => {
        const r = await handInCount(entry);
        return { ok: r.status !== "error", error: r.message, retry: r.retry };
      });
      show();
      if (gone) return;
      if (result.rejected.length)
        setRefused((x) => [
          ...x,
          ...result.rejected.map(({ entry, error }) => ({ name: entry.tillName, why: error })),
        ]);
      if (result.sent) {
        notice?.(t("sent", { n: result.sent }));
        if (back) router.push(back);
        router.refresh();
      }
    };
    void send();
    window.addEventListener("online", send);
    return () => {
      gone = true;
      window.removeEventListener("online", send);
    };
  }, [userId, back, notice, router, t]);

  return (
    <div className="flex flex-col gap-3 empty:hidden" aria-live="polite">
      {waiting ? <Alert tone="info">{t("waiting", { n: waiting })}</Alert> : null}
      {refused.map((r, i) => (
        <Alert key={i} tone="danger" title={r.name}>
          {r.why}
        </Alert>
      ))}
    </div>
  );
}
