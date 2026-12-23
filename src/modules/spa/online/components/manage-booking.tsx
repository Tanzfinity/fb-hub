"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, Badge } from "@/components/ui/feedback";
import { formatPence } from "@/core/money";
import { accentStyle } from "../accent";
import { cancelAction, startAction, viewAction } from "../actions";
import { dateText, timeText } from "../flow";
import type { GuestBooking, OnlineError } from "../types";

type Shown =
  | { state: "loading" | "incomplete" | "gone" | "failed" }
  | { state: "booking"; booking: GuestBooking };

const onHash = (changed: () => void) => {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
};

/** Stripe's page opened beside this one, during the booking itself. */
export type PayLink = { href: string; newTab: boolean };

/** While a card is awaited, the page looks again by itself. */
const LOOK_AGAIN_MS = 4000;

/**
 * Reads the private part of the link in the browser: it is never in a page address the server logs.
 * During a booking the link is not in the address yet, so it is passed in.
 */
export function ManageBooking({
  token: given,
  payLink,
}: {
  token?: string;
  payLink?: PayLink;
} = {}) {
  const hash = useSyncExternalStore(
    onHash,
    () => window.location.hash.slice(1),
    () => null,
  );
  const token = given ?? hash;
  // Stripe sends the guest back with ?card=done; its message to us can take a few seconds more
  const returned = useSyncExternalStore(
    onHash,
    () => new URLSearchParams(window.location.search).get("card") === "done",
    () => false,
  );
  const [answer, setAnswer] = useState<{ token: string; shown: Shown } | null>(null);
  const [error, setError] = useState<OnlineError | null>(null);

  const load = useCallback(async (value: string) => {
    const r = await viewAction(value).catch(() => ({ ok: false }) as const);
    setAnswer({
      token: value,
      shown: !r.ok
        ? { state: "failed" }
        : r.booking
          ? { state: "booking", booking: r.booking }
          : { state: "gone" },
    });
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the answer arrives after the call
    if (token) void load(token);
  }, [token, load]);

  const status = answer?.shown.state === "booking" ? answer.shown.booking.status : null;
  useEffect(() => {
    if (!token || status !== "awaiting_payment") return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load(token);
    }, LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [token, status, load]);

  const shown: Shown =
    token === ""
      ? { state: "incomplete" }
      : token && answer?.token === token
        ? answer.shown
        : { state: "loading" };
  return (
    <ManageView
      shown={shown}
      error={error}
      returned={returned && !given}
      payLink={payLink}
      onRetry={() => token && void load(token)}
      onPay={async () => {
        if (!token) return;
        setError(null);
        const r = await startAction(token).catch(() => ({ ok: false, error: "payment" }) as const);
        if (r.ok) return window.location.assign(r.url);
        setError(r.error);
        await load(token);
      }}
      onCancel={async () => {
        if (!token) return;
        setError(null);
        const r = await cancelAction(token).catch(() => ({ ok: false, error: "generic" }) as const);
        if (!r.ok) setError(r.error);
        await load(token);
      }}
    />
  );
}

export function ManageView({
  shown,
  error,
  returned = false,
  payLink,
  onRetry,
  onPay,
  onCancel,
}: {
  shown: Shown;
  error: OnlineError | null;
  /** The guest has just come back from Stripe's page. */
  returned?: boolean;
  payLink?: PayLink;
  onRetry: () => void;
  onPay?: () => Promise<void>;
  onCancel: () => Promise<void>;
}) {
  const t = useTranslations("spaOnline");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async (action?: () => Promise<void>) => {
    setBusy(true);
    await action?.();
    setBusy(false);
  };
  if (shown.state === "loading") {
    return (
      <p role="status" className="text-muted-foreground flex items-center gap-2">
        <Loader2 className="size-4 animate-spin" aria-hidden /> {t("manage.loading")}
      </p>
    );
  }
  if (shown.state === "incomplete" || shown.state === "gone") {
    return (
      <Alert tone="warning" title={t(`manage.${shown.state}Title`)}>
        {t(`manage.${shown.state}Body`)}
      </Alert>
    );
  }
  if (shown.state !== "booking") {
    return (
      <div className="flex flex-col items-start gap-3">
        <Alert tone="danger">{t("manage.failed")}</Alert>
        <Button type="button" onClick={onRetry}>
          {t("manage.retry")}
        </Button>
      </div>
    );
  }
  const b = shown.booking;
  const status =
    b.status === "cancelled"
      ? t(
          b.cancelled_by === "guest"
            ? "manage.status.cancelledByGuest"
            : "manage.status.cancelledBySpa",
        )
      : t(`manage.status.${b.status}`);
  return (
    <div className="flex flex-col gap-5" style={accentStyle(b.accent)}>
      {b.demo ? <Alert live={false}>{t("demo")}</Alert> : null}
      <div className="flex flex-wrap items-center gap-3" role="status">
        <h2 className="text-xl font-bold">{b.spa}</h2>
        <Badge tone={b.status === "confirmed" ? "success" : "neutral"}>{status}</Badge>
      </div>
      <p>
        {b.ref ? (
          <>
            <span className="text-muted-foreground">{t("done.reference")}</span>{" "}
            <span className="font-semibold">{b.ref}</span>,{" "}
          </>
        ) : null}
        {t("guestCount", { count: b.party })}
      </p>
      <ul className="flex flex-col gap-2">
        {(b.items ?? []).map((i) => (
          <li key={i.starts_at + i.name}>
            <span className="font-semibold">{i.name}</span>, {dateText(i.starts_at)},{" "}
            {timeText(i.starts_at)}, {t("minutes", { minutes: i.minutes })}
          </li>
        ))}
      </ul>
      {b.status === "cancelled" || !b.ref ? null : (
        <p>
          {t("total", { price: formatPence(b.total_pence) })}.{" "}
          {!b.payment || b.payment.mode === "guarantee" ? t("payAtSpa") : null}
        </p>
      )}
      {b.ref ? <Paid booking={b} /> : null}
      {b.status === "awaiting_payment" ? (
        <div className="flex flex-col items-start gap-3">
          <p>
            {returned
              ? t("manage.checking")
              : t("manage.awaitingBody", { time: timeText(b.hold_until ?? b.cancel_by) })}
          </p>
          {returned ? null : payLink ? (
            <Button asChild>
              <a
                href={payLink.href}
                {...(payLink.newTab ? { target: "_blank", rel: "noopener" } : {})}
              >
                {t("card.link")}
                {payLink.newTab ? <span className="sr-only"> ({t("newTab")})</span> : null}
              </a>
            </Button>
          ) : (
            <Button type="button" disabled={busy} onClick={() => run(onPay)}>
              {t("pay.go")}
            </Button>
          )}
          {returned ? null : (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => run(onCancel)}>
              {t("manage.letGo")}
            </Button>
          )}
        </div>
      ) : null}
      {b.status === "payment_ended" || b.status === "payment_refunded" ? (
        <div className="flex flex-col items-start gap-3">
          <p>
            {b.status === "payment_ended"
              ? t("manage.endedBody")
              : t("manage.refundedBody", {
                  price: b.payment?.amount_pence ? formatPence(b.payment.amount_pence) : "none",
                })}
          </p>
          {b.slug ? (
            <Button asChild variant="secondary">
              <a href={`/book/${b.slug}`}>{t("manage.again")}</a>
            </Button>
          ) : null}
        </div>
      ) : null}
      {b.policy ? (
        <section className="flex flex-col gap-1 text-sm">
          <h3 className="font-semibold">{t("policyTitle")}</h3>
          <p className="break-words whitespace-pre-line">{b.policy}</p>
        </section>
      ) : null}
      {error ? <Alert tone="danger">{t(`errors.${error}`, { phone: b.phone ?? "" })}</Alert> : null}
      {b.can_cancel ? (
        asking ? (
          <div className="flex flex-col gap-3">
            <p className="font-semibold">{t("manage.cancelAsk")}</p>
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                variant="destructive"
                disabled={busy}
                onClick={async () => {
                  await run(onCancel);
                  setAsking(false);
                }}
              >
                {t("manage.cancelYes")}
              </Button>
              <Button type="button" variant="secondary" autoFocus onClick={() => setAsking(false)}>
                {t("manage.cancelNo")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-start gap-2">
            <p className="text-sm">
              {t("manage.cancelBy", { when: `${dateText(b.cancel_by)}, ${timeText(b.cancel_by)}` })}
            </p>
            <Button type="button" variant="secondary" onClick={() => setAsking(true)}>
              {t("manage.cancel")}
            </Button>
          </div>
        )
      ) : b.phone && (b.status === "requested" || b.status === "confirmed") ? (
        <p>{t("manage.callToCancel", { phone: b.phone })}</p>
      ) : b.phone ? (
        <p>{t("manage.call", { phone: b.phone })}</p>
      ) : null}
    </div>
  );
}

/** What was agreed, paid, given back or charged. */
function Paid({ booking: b }: { booking: GuestBooking }) {
  const t = useTranslations("spaOnline.manage");
  const p = b.payment;
  if (!p) return null;
  const rest = b.total_pence - p.amount_pence;
  return (
    <section className="flex flex-col gap-1">
      <p className="font-semibold">
        {p.mode === "guarantee"
          ? t("guaranteed", { price: formatPence(p.terms_amount_pence) })
          : t("paid", { price: formatPence(p.amount_pence) })}
      </p>
      {p.mode === "deposit" && rest > 0 && b.status !== "cancelled" && b.status !== "no_show" ? (
        <p>{t("balance", { price: formatPence(rest) })}</p>
      ) : null}
      {p.refund_pence > 0 ? <p>{t("refund", { price: formatPence(p.refund_pence) })}</p> : null}
      {p.fee_pence > 0 ? <p>{t("fee", { price: formatPence(p.fee_pence) })}</p> : null}
      <h3 className="mt-2 text-sm font-semibold">{t("termsTitle")}</h3>
      <p className="text-sm break-words">{p.terms}</p>
    </section>
  );
}
