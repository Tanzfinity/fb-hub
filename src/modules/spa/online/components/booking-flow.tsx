"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useReducer, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { formatPence } from "@/core/money";
import { solveChallenge } from "@/lib/proof-of-work";
import { cn } from "@/lib/utils";
import {
  cancelAction,
  challengeAction,
  quoteAction,
  requestAction,
  startAction,
  timesAction,
} from "../actions";
import {
  addDays,
  byPartOfDay,
  dateText,
  dayIso,
  flowReducer,
  startFlow,
  stepsFor,
  timeText,
  totalPence,
  weekFrom,
  type FlowState,
  type Guest,
} from "../flow";
import { guestErrors, type GuestField } from "../schemas";
import type { OnlineItem, PublicMenu, Quote } from "../types";
import { ManageBooking } from "./manage-booking";

type Proof = { challenge: string; signature: string; solution: string };

/** A new challenge from the database and its answer, worked out in this browser. */
async function newProof(signal: AbortSignal): Promise<Proof | null> {
  const result = await challengeAction();
  if (!result.ok) return null;
  // The database refuses a check under 3 seconds old. A browser that fills the form in by itself can
  // be quicker than that, so the wait happens here and not as an error.
  const oldEnough = new Promise((done) => setTimeout(done, 3500));
  const { challenge, signature } = result.challenge;
  const solution = await solveChallenge(result.challenge, signal);
  await oldEnough;
  return solution ? { challenge, signature, solution } : null;
}

/** The whole booking, on the spa's own page or inside the business's website. */
export function BookingFlow({
  slug,
  menu,
  mode,
  today,
}: {
  slug: string;
  menu: PublicMenu;
  mode: "page" | "embed";
  /** yyyy-mm-dd in London, from the server so both sides draw the same days. */
  today: string;
}) {
  const t = useTranslations("spaOnline");
  const router = useRouter();
  const [s, send] = useReducer(flowReducer, today, startFlow);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const proof = useRef<Promise<Proof | null> | null>(null);
  const itemKey = s.item?.key;

  // Each step starts at its heading, for screen readers and for anyone scrolled down a long list.
  useEffect(() => {
    if (!moved.current) return;
    heading.current?.focus();
  }, [s.step]);
  const go: typeof send = (event) => {
    moved.current = true;
    send(event);
  };

  // The day's times. `null` times means they still have to be loaded.
  const loading = s.step === "when" && s.times === null && !!itemKey;
  useEffect(() => {
    if (!loading || !itemKey) return;
    let current = true;
    void timesAction({ slug, key: itemKey, party: s.party, on: s.on })
      .catch(() => ({ ok: false, error: "generic" }) as const)
      .then((r) => {
        if (!current) return;
        send({ type: "times", on: s.on, times: r.ok ? r.times : [] });
        if (!r.ok) send({ type: "failed", error: r.error });
      });
    return () => {
      current = false;
    };
  }, [loading, itemKey, s.party, s.on, slug]);

  // The form check is worked out while the guest types.
  const filling = s.step === "details" || s.step === "pay";
  useEffect(() => {
    if (!filling || proof.current) return;
    const ctrl = new AbortController();
    proof.current = newProof(ctrl.signal).catch(() => null);
    return () => {
      ctrl.abort();
      proof.current = null;
    };
  }, [filling]);

  /** The details are in: straight to booking, or first the terms when the spa asks for a card. */
  async function next(guest: Guest) {
    if (s.sending || !s.item) return;
    if (menu.payment === "none") return submit(guest);
    send({ type: "guest", guest });
    send({ type: "send" });
    const r = await quoteAction({ slug, key: s.item.key, party: s.party }).catch(
      () => ({ ok: false, error: "generic" }) as const,
    );
    if (!r.ok) send({ type: "failed", error: r.error });
    else if (r.quote.mode === "none") await submit(guest);
    else go({ type: "quote", quote: r.quote });
  }

  async function submit(guest: Guest, quote?: Quote) {
    if (!s.item || !s.startsAt) return;
    send({ type: "guest", guest });
    send({ type: "send" });
    const answer = await (proof.current ??= newProof(new AbortController().signal).catch(
      () => null,
    ));
    const result = answer
      ? await requestAction({
          slug,
          key: s.item.key,
          party: s.party,
          startsAt: s.startsAt,
          totalPence: totalPence(s),
          ...(quote?.terms ? { agreedPence: quote.agreed_pence, agreedTerms: quote.terms } : {}),
          ...guest,
          ...answer,
        }).catch(() => ({ ok: false, error: "generic" }) as const)
      : ({ ok: false, error: "generic" } as const);
    if (result.ok && result.booked.status !== "awaiting_payment") {
      go({ type: "booked", booked: result.booked });
      return;
    }
    if (result.ok) {
      const { token } = result.booked;
      const page = await startAction(token).catch(() => ({ ok: false }) as const);
      if (page.ok) {
        go({ type: "booked", booked: result.booked, payUrl: page.url });
        // inside a business's website the guest opens Stripe with a link: it cannot be shown in a frame
        if (mode === "page") window.location.assign(page.url);
        return;
      }
      // nobody can pay, so the time is not kept from others
      await cancelAction(token).catch(() => null);
      proof.current = null;
      send({ type: "failed", error: "payment" });
      return;
    }
    // each check works once, refused or not: the next press works out a new one
    proof.current = null;
    if (result.error === "price") router.refresh();
    if (result.error === "gone") moved.current = true;
    send({ type: "failed", error: result.error });
  }

  const steps: readonly string[] = stepsFor(menu.payment);
  const step = steps.indexOf(s.step);
  const title =
    s.step === "done"
      ? t(s.booked?.status === "confirmed" ? "done.confirmed" : "done.requested")
      : s.step === "card"
        ? t("card.title")
        : t(`steps.${s.step}`);
  return (
    <div className="flex flex-col gap-5">
      {menu.demo ? <Alert live={false}>{t("demo")}</Alert> : null}
      <header className="flex flex-col gap-1">
        {step >= 0 ? (
          <p className="text-muted-foreground text-sm">
            {t("stepOf", { n: step + 1, total: steps.length })}
          </p>
        ) : null}
        <h2 ref={heading} tabIndex={-1} className="text-xl font-bold outline-none">
          {title}
        </h2>
      </header>
      {s.error ? (
        <Alert tone="danger">{t(`errors.${s.error}`, { phone: menu.phone })}</Alert>
      ) : null}
      {s.step === "choose" ? (
        <ChooseStep
          items={menu.items}
          onChoose={(item) =>
            go({ type: "choose", item, party: Math.max(s.party, item.party_min) })
          }
        />
      ) : null}
      {s.step === "when" && s.item ? (
        <WhenStep
          state={s}
          item={s.item}
          first={today}
          last={addDays(today, menu.days_ahead)}
          onBack={() => go({ type: "back", step: "choose" })}
          onParty={(party) => send({ type: "party", party })}
          onDay={(on) => send({ type: "day", on })}
          onTime={(startsAt) => go({ type: "time", startsAt })}
        />
      ) : null}
      {s.step === "details" && s.item && s.startsAt ? (
        <DetailsStep
          state={s}
          item={s.item}
          startsAt={s.startsAt}
          menu={menu}
          onBack={(guest) => {
            send({ type: "guest", guest });
            go({ type: "back", step: "when" });
          }}
          onSubmit={(guest) => void next(guest)}
        />
      ) : null}
      {s.step === "pay" && s.item && s.startsAt && s.quote && s.quote.mode !== "none" ? (
        <PayStep
          state={s}
          item={s.item}
          startsAt={s.startsAt}
          quote={s.quote}
          menu={menu}
          onBack={() => go({ type: "back", step: "details" })}
          onAgree={() => {
            if (!s.sending) void submit(s.guest, s.quote ?? undefined);
          }}
        />
      ) : null}
      {s.step === "card" && s.booked && s.payUrl ? (
        <div className="flex flex-col gap-6">
          <ManageBooking
            token={s.booked.token}
            payLink={{ href: s.payUrl, newTab: mode === "embed" }}
          />
          <PrivateLink token={s.booked.token} mode={mode} body={t("card.linkBody")} />
        </div>
      ) : null}
      {s.step === "done" && s.booked && s.item && s.startsAt ? (
        <DoneStep state={s} item={s.item} startsAt={s.startsAt} booked={s.booked} mode={mode} />
      ) : null}
    </div>
  );
}

export function ChooseStep({
  items,
  onChoose,
}: {
  items: OnlineItem[];
  onChoose: (item: OnlineItem) => void;
}) {
  const t = useTranslations("spaOnline");
  const groups: [string, OnlineItem[]][] = [];
  for (const item of items) {
    const name = item.kind === "package" ? t("packages") : (item.category ?? t("treatments"));
    const group = groups.find(([n]) => n === name);
    if (group) group[1].push(item);
    else groups.push([name, [item]]);
  }
  return groups.map(([name, list]) => (
    <section key={name} className="flex flex-col gap-3">
      <h3 className="font-semibold">{name}</h3>
      <ul className="grid gap-3 sm:grid-cols-2">
        {list.map((item) => (
          <li key={item.key}>
            <Card className="h-full">
              <CardContent className="flex h-full flex-col gap-2 pt-5">
                <p className="font-semibold break-words">{item.name}</p>
                {item.description ? (
                  <p className="text-sm break-words whitespace-pre-line">{item.description}</p>
                ) : null}
                {item.treatments ? (
                  <p className="text-sm">{t("includes", { list: item.treatments.join(", ") })}</p>
                ) : null}
                {item.inclusions ? (
                  <p className="text-sm break-words whitespace-pre-line">
                    {t("alsoIncludes", { text: item.inclusions })}
                  </p>
                ) : null}
                <p className="text-muted-foreground text-sm">
                  {t("minutes", { minutes: item.minutes })}
                  {item.party_min === 2 ? `. ${t("forTwo")}` : null}
                </p>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-2">
                  <span className="font-semibold">
                    {t("perPerson", { price: formatPence(item.price_pence) })}
                  </span>
                  <Button
                    type="button"
                    aria-label={t("chooseNamed", { name: item.name })}
                    onClick={() => onChoose(item)}
                  >
                    {t("choose")}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  ));
}

const SHORT_DAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });
const SHORT_DATE = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "2-digit",
  timeZone: "UTC",
});

export function WhenStep({
  state: s,
  item,
  first,
  last,
  onBack,
  onParty,
  onDay,
  onTime,
}: {
  state: FlowState;
  item: OnlineItem;
  first: string;
  last: string;
  onBack: () => void;
  onParty: (party: number) => void;
  onDay: (on: string) => void;
  onTime: (startsAt: string) => void;
}) {
  const t = useTranslations("spaOnline");
  // weeks count from today, so the chosen day is always on show
  const offset = Math.floor((Date.parse(s.on) - Date.parse(first)) / 86_400_000 / 7) * 7;
  const start = addDays(first, offset);
  const days = weekFrom(start, last);
  const date = dateText(dayIso(s.on));
  return (
    <div className="flex flex-col gap-5">
      <Chosen onBack={onBack}>
        {item.name}, {t("perPerson", { price: formatPence(item.price_pence) })}
      </Chosen>
      {item.party_min < item.party_max ? (
        <div className="max-w-40">
          <Field id="spa-online-party" label={t("guests")}>
            <Select
              value={String(s.party)}
              onChange={(e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
                onParty(Number(e.target.value))
              }
            >
              {Array.from({ length: item.party_max - item.party_min + 1 }, (_, i) => (
                <option key={i} value={item.party_min + i}>
                  {item.party_min + i}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      ) : null}
      <div role="group" aria-label={t("days")} className="flex flex-col gap-3">
        <div className="flex justify-between">
          <Button
            type="button"
            variant="secondary"
            size="icon"
            aria-label={t("earlier")}
            disabled={offset === 0}
            onClick={() => onDay(addDays(start, -7))}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="icon"
            aria-label={t("later")}
            disabled={addDays(start, 7) > last}
            onClick={() => onDay(addDays(start, 7))}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
          {days.map((d) => (
            <Pick key={d} on={d === s.on} onClick={() => onDay(d)} label={dateText(dayIso(d))}>
              <span className="text-xs">{SHORT_DAY.format(new Date(dayIso(d)))}</span>
              <span>{SHORT_DATE.format(new Date(dayIso(d)))}</span>
            </Pick>
          ))}
        </div>
      </div>
      <div aria-live="polite" className="flex flex-col gap-4">
        {s.times === null ? (
          <p className="text-muted-foreground flex items-center gap-2 text-sm">
            <Loader2 className="size-4 animate-spin" aria-hidden /> {t("loadingTimes")}
          </p>
        ) : s.times.length === 0 ? (
          s.error && s.error !== "gone" ? null : (
            <div className="flex flex-wrap items-center gap-3">
              <p>{t("noTimes", { date })}</p>
              {s.on < last ? (
                <Button type="button" variant="secondary" onClick={() => onDay(addDays(s.on, 1))}>
                  {t("nextDay")}
                </Button>
              ) : null}
            </div>
          )
        ) : (
          <>
            <h3 className="font-semibold">{t("timesFor", { date })}</h3>
            {byPartOfDay(s.times).map((g) => (
              <div key={g.part} role="group" aria-label={t(g.part)} className="flex flex-col gap-2">
                <p className="text-muted-foreground text-sm">{t(g.part)}</p>
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
                  {g.times.map((time) => (
                    <Pick key={time} on={time === s.startsAt} onClick={() => onTime(time)}>
                      {timeText(time)}
                    </Pick>
                  ))}
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

function Pick({
  on,
  label,
  onClick,
  children,
}: {
  on: boolean;
  label?: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "flex min-h-11 flex-col items-center justify-center rounded-md border px-1 py-1 text-sm font-semibold",
        on ? "border-cta bg-cta text-cta-foreground" : "border-input bg-surface hover:bg-tint",
      )}
    >
      {children}
    </button>
  );
}

function Chosen({ children, onBack }: { children: React.ReactNode; onBack: () => void }) {
  const t = useTranslations("spaOnline");
  return (
    <div className="bg-surface-muted flex flex-wrap items-center justify-between gap-2 rounded-md px-4 py-2">
      <p className="text-sm font-semibold break-words">{children}</p>
      <Button type="button" variant="ghost" size="sm" onClick={onBack}>
        {t("change")}
      </Button>
    </div>
  );
}

export function DetailsStep({
  state: s,
  item,
  startsAt,
  menu,
  onBack,
  onSubmit,
}: {
  state: FlowState;
  item: OnlineItem;
  startsAt: string;
  menu: PublicMenu;
  onBack: (guest: Guest) => void;
  onSubmit: (guest: Guest) => void;
}) {
  const t = useTranslations("spaOnline");
  const [guest, setGuest] = useState(s.guest);
  const [wrong, setWrong] = useState<GuestField[]>([]);
  const form = useRef<HTMLFormElement>(null);
  const field = (name: GuestField, type: string, autoComplete: string, maxLength: number) => (
    <Field
      id={`spa-online-${name}`}
      label={t(name)}
      hint={name === "phone" ? t("phoneHint") : undefined}
      error={wrong.includes(name) ? t(`fields.${name}`) : undefined}
    >
      <Input
        name={name}
        type={type}
        autoComplete={autoComplete}
        maxLength={maxLength}
        required
        value={guest[name]}
        onChange={(e) => setGuest({ ...guest, [name]: e.target.value })}
      />
    </Field>
  );
  return (
    <form
      ref={form}
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        const bad = guestErrors(guest);
        setWrong(bad);
        if (bad.length) form.current?.querySelector<HTMLElement>(`[name="${bad[0]}"]`)?.focus();
        else onSubmit(guest);
      }}
    >
      <Chosen onBack={() => onBack(guest)}>
        {item.name}, {dateText(startsAt)}, {timeText(startsAt)},{" "}
        {t("guestCount", { count: s.party })}
      </Chosen>
      <div className="grid gap-4 sm:grid-cols-2">
        {field("name", "text", "name", 80)}
        {field("email", "email", "email", 254)}
        {field("phone", "tel", "tel", 30)}
      </div>
      <div className="flex flex-col gap-2 text-sm">
        {item.consultation ? <p>{t("consultation")}</p> : null}
        <p>{t("noHealth")}</p>
        <p>
          <a
            href={menu.privacy_url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent-text underline underline-offset-4"
          >
            {t("privacy", { business: menu.business })}
            <span className="sr-only"> ({t("newTab")})</span>
          </a>
        </p>
      </div>
      <section className="flex flex-col gap-1 text-sm">
        <h3 className="font-semibold">{t("policyTitle")}</h3>
        {menu.policy ? <p className="break-words whitespace-pre-line">{menu.policy}</p> : null}
        <p>{t("cancelNotice", { hours: menu.cancel_hours })}</p>
      </section>
      <div className="flex flex-col gap-2">
        <p className="font-semibold">{t("total", { price: formatPence(totalPence(s)) })}</p>
        <p className="text-muted-foreground text-sm">
          {menu.payment === "none" ? t("payAtSpa") : t(`payNext.${menu.payment}`)}{" "}
          {menu.request ? t("requestNote") : null}
        </p>
        <Button
          type="submit"
          size="lg"
          className="self-start"
          aria-disabled={s.sending || undefined}
        >
          {s.sending ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {s.sending
            ? t("sending")
            : t(menu.payment !== "none" ? "continue" : menu.request ? "sendRequest" : "bookNow")}
        </Button>
      </div>
    </form>
  );
}

/** The amount, the spa's rules and the words the guest agrees to, before anything is held. */
export function PayStep({
  state: s,
  item,
  startsAt,
  quote,
  menu,
  onBack,
  onAgree,
}: {
  state: FlowState;
  item: OnlineItem;
  startsAt: string;
  quote: Exclude<Quote, { mode: "none" }>;
  menu: PublicMenu;
  onBack: () => void;
  onAgree: () => void;
}) {
  const t = useTranslations("spaOnline");
  const [agreed, setAgreed] = useState(false);
  const [asked, setAsked] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const missing = asked && !agreed;
  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        setAsked(true);
        if (agreed) onAgree();
        else box.current?.focus();
      }}
    >
      <Chosen onBack={onBack}>
        {item.name}, {dateText(startsAt)}, {timeText(startsAt)},{" "}
        {t("guestCount", { count: s.party })}
      </Chosen>
      <div className="flex flex-col gap-1">
        <p>{t("total", { price: formatPence(totalPence(s)) })}</p>
        <p className="text-lg font-semibold">
          {quote.amount_pence > 0
            ? t("pay.now", { price: formatPence(quote.amount_pence) })
            : t("pay.nothing")}
        </p>
      </div>
      {menu.policy ? (
        <section className="flex flex-col gap-1 text-sm">
          <h3 className="font-semibold">{t("policyTitle")}</h3>
          <p className="break-words whitespace-pre-line">{menu.policy}</p>
        </section>
      ) : null}
      <div className="flex flex-col gap-2">
        <label className="flex min-h-11 cursor-pointer items-start gap-3">
          <input
            ref={box}
            type="checkbox"
            required
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            aria-invalid={missing || undefined}
            aria-describedby={missing ? "spa-online-agree-error" : undefined}
            className="accent-cta mt-0.5 size-6 shrink-0"
          />
          <span className="break-words">{quote.terms}</span>
        </label>
        {missing ? (
          <p id="spa-online-agree-error" role="alert" className="text-danger text-sm">
            {t("pay.agree")}
          </p>
        ) : null}
      </div>
      <p className="text-muted-foreground text-sm">
        {t("pay.stripe")} {t("pay.hold")} {menu.request ? t("requestNote") : null}
      </p>
      <Button type="submit" size="lg" className="self-start" aria-disabled={s.sending || undefined}>
        {s.sending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {s.sending ? t("sending") : t("pay.go")}
      </Button>
    </form>
  );
}

export function DoneStep({
  state: s,
  item,
  startsAt,
  booked,
  mode,
}: {
  state: FlowState;
  item: OnlineItem;
  startsAt: string;
  booked: NonNullable<FlowState["booked"]>;
  mode: "page" | "embed";
}) {
  const t = useTranslations("spaOnline");
  return (
    <div className="flex flex-col gap-5">
      <p>{t(booked.status === "confirmed" ? "done.confirmedBody" : "done.requestedBody")}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="text-muted-foreground">{t("done.reference")}</dt>
        <dd className="font-semibold">{booked.ref}</dd>
      </dl>
      <p>
        {item.name}, {dateText(startsAt)}, {timeText(startsAt)},{" "}
        {t("guestCount", { count: s.party })}
      </p>
      {item.consultation ? <p className="text-sm">{t("consultation")}</p> : null}
      <PrivateLink token={booked.token} mode={mode} body={t("done.linkBody")} />
    </div>
  );
}

/** The link that shows and cancels the booking. It is shown once and kept nowhere. */
function PrivateLink({
  token,
  mode,
  body,
}: {
  token: string;
  mode: "page" | "embed";
  body: string;
}) {
  const t = useTranslations("spaOnline");
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const path = `/book/manage#${token}`;
  const link = typeof window === "undefined" ? path : new URL(path, window.location.origin).href;
  return (
    <section className="flex flex-col gap-3">
      <h3 className="font-semibold">{t("done.linkTitle")}</h3>
      <p className="text-sm">{body}</p>
      <Input ref={box} readOnly value={link} aria-label={t("done.linkTitle")} />
      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
            } catch {
              // some websites do not let a frame copy: the guest can copy the selected link
              box.current?.select();
            }
          }}
        >
          {copied ? <Check aria-hidden /> : null}
          {t(copied ? "done.copied" : "done.copy")}
        </Button>
        <Button asChild variant="secondary">
          <a href={link} {...(mode === "embed" ? { target: "_blank", rel: "noopener" } : {})}>
            {t("done.open")}
            {mode === "embed" ? <span className="sr-only"> ({t("newTab")})</span> : null}
          </a>
        </Button>
      </div>
      <p role="status" className="sr-only">
        {copied ? t("done.copied") : ""}
      </p>
    </section>
  );
}
