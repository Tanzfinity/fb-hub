"use client";

import { tellStuck } from "@/lib/stuck";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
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
import { formatDate } from "@/core/time";
import { handInCount } from "../count-actions";
import type { Kept } from "@/lib/outbox";
import { countOutbox, type CountEntry } from "../count-outbox";
import { exact } from "../day-words";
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

/** The phone's clock goes with it, so that a wrong one does not matter: see handInCount(). */
const send = (entry: CountEntry) => handInCount(entry, new Date().toISOString());

/** Said when what is kept on this phone changed, so that the form and the list of kept counts agree. */
const CHANGED = "fbhub:till-counts";
const tell = () => window.dispatchEvent(new Event(CHANGED));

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
  // Refused once it was sent: the form is back, as it was typed.
  useEffect(() => {
    if (!kept) return;
    const look = () => {
      const mine = countOutbox.read(userId).find((e) => e.clientId === clientId);
      if (mine?.refused !== undefined) setKept(false);
    };
    window.addEventListener(CHANGED, look);
    return () => window.removeEventListener(CHANGED, look);
  }, [kept, userId, clientId]);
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
      payload: { ...read.payload, billed: till.billed },
    };
    const keep = () => {
      countOutbox.add(userId, entry);
      // Another page can't open without a connection, so this one says it.
      setKept(true);
    };
    if (!navigator.onLine) return keep();
    startTransition(async () => {
      try {
        const result = await send(entry);
        if (result.status === "error" && result.retry) return keep();
        if (result.status === "error") return setError(result.message ?? null);
        countOutbox.remove(userId, entry.clientId);
        tell();
        notice?.(result.message ?? t("handedIn"));
        router.push(back);
      } catch (error) {
        tellStuck(error);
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
          {/* The number pad of a phone has no minus. */}
          <label className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              className="accent-primary size-5 shrink-0"
              checked={/^\s*[-\u2212]/.test(typed.card)}
              data-controlled={/^\s*[-\u2212]/.test(typed.card)}
              onChange={(e) =>
                change({
                  card: (e.target.checked ? "-" : "") + typed.card.replace(/^\s*[-\u2212]/, ""),
                })
              }
            />
            {t("cardBelow")}
          </label>
        </BoxBody>
      </TintBox>

      <TintBox heading="h2" tone="cream" title={t("boxes.paidOut")}>
        <BoxBody>
          <p>{t("paidOutHint")}</p>
          {till.billed ? <Alert tone="info">{t("billed", { n: till.billed })}</Alert> : null}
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

/** A count that was refused, with everything that was counted, until the person sends it again or takes it off the phone. */
function RefusedCount({
  entry,
  onRetry,
  onRemove,
}: {
  entry: Kept<CountEntry>;
  onRetry: () => void;
  onRemove: () => void;
}) {
  const t = useTranslations("finance.close.count");
  const [asking, setAsking] = useState(false);
  const { payload: p } = entry;
  const cash = countTotal({ notes: p.notes, coins: p.coins_pence, float: 0 }).counted ?? 0;
  const drawer = [
    ...NOTES.filter((n) => p.notes[n]).map((n) =>
      t("refusedNotes", { n: p.notes[n], note: Number(n) / 100 }),
    ),
    t("refusedCoins", { amount: formatPence(p.coins_pence) }),
  ];
  return (
    <Alert tone="danger" title={t("refused", { till: entry.tillName, day: formatDate(entry.day) })}>
      <div className="flex flex-col items-start gap-3">
        <p>{entry.refused}</p>
        <div>
          <p>{t("refusedKept")}</p>
          <ul className="list-disc pl-5">
            <li>{t("refusedCash", { amount: formatPence(cash), list: drawer.join(", ") })}</li>
            {p.card_pence === null ? null : (
              <li>{t("refusedCard", { amount: exact(p.card_pence) })}</li>
            )}
            {p.paid_out.map((x, i) => (
              <li key={i}>{t("refusedPaid", { what: x.what, amount: formatPence(x.pence) })}</li>
            ))}
            {p.reason ? <li>{p.reason}</li> : null}
          </ul>
        </div>
        {asking ? <p className="font-semibold">{t("takeOffAsk")}</p> : null}
        <div className="flex flex-wrap gap-2">
          {asking ? (
            <>
              <Button type="button" variant="secondary" onClick={onRemove}>
                {t("takeOffYes")}
              </Button>
              <Button type="button" autoFocus onClick={() => setAsking(false)}>
                {t("keep")}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" onClick={onRetry}>
                {t("tryAgain")}
              </Button>
              <Button type="button" variant="secondary" onClick={() => setAsking(true)}>
                {t("takeOff")}
              </Button>
            </>
          )}
        </div>
      </div>
    </Alert>
  );
}

/** Counts that wait on this phone: sent when the connection is back. One that is refused stays, with its amounts. */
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
  const [kept, setKept] = useState<Kept<CountEntry>[]>([]);
  const waiting = kept.filter((e) => e.refused === undefined).length;

  const here = useRef(true);
  const flush = useCallback(async () => {
    const show = () => setKept(countOutbox.read(userId));
    show();
    if (!navigator.onLine || !countOutbox.read(userId).length) return;
    const result = await countOutbox.flush(userId, async (entry) => {
      const r = await send(entry);
      return { ok: r.status !== "error", error: r.message, retry: r.retry };
    });
    show();
    tell();
    if (result.sent && here.current) {
      notice?.(t("sent", { n: result.sent }));
      if (back) router.push(back);
      router.refresh();
    }
  }, [userId, back, notice, router, t]);

  useEffect(() => {
    // After the page is drawn: what is on this phone is only known here.
    here.current = true;
    const first = setTimeout(flush);
    const look = () => setKept(countOutbox.read(userId));
    window.addEventListener("online", flush);
    window.addEventListener(CHANGED, look);
    return () => {
      here.current = false;
      clearTimeout(first);
      window.removeEventListener("online", flush);
      window.removeEventListener(CHANGED, look);
    };
  }, [flush, userId]);

  return (
    <div className="flex flex-col gap-3 empty:hidden" aria-live="polite">
      {waiting ? <Alert tone="info">{t("waiting", { n: waiting })}</Alert> : null}
      {kept
        .filter((e) => e.refused !== undefined)
        .map((e) => (
          <RefusedCount
            key={e.clientId}
            entry={e}
            onRetry={() => {
              countOutbox.retry(userId, e.clientId);
              void flush();
            }}
            onRemove={() => {
              countOutbox.remove(userId, e.clientId);
              setKept(countOutbox.read(userId));
            }}
          />
        ))}
    </div>
  );
}
