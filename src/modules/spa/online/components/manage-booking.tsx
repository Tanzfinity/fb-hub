"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, Badge } from "@/components/ui/feedback";
import { formatPence } from "@/core/money";
import { accentStyle } from "@/core/visitor/accent";
import { cancelAction, viewAction } from "../actions";
import { dateText, timeText } from "../flow";
import type { GuestBooking, OnlineError } from "../types";

type Shown =
  | { state: "loading" | "incomplete" | "gone" | "failed" }
  | { state: "booking"; booking: GuestBooking };

const onHash = (changed: () => void) => {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
};

/** Reads the private part of the link in the browser: it is never in a page address the server logs. */
export function ManageBooking() {
  const token = useSyncExternalStore(
    onHash,
    () => window.location.hash.slice(1),
    () => null,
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
      onRetry={() => token && void load(token)}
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
  onRetry,
  onCancel,
}: {
  shown: Shown;
  error: OnlineError | null;
  onRetry: () => void;
  onCancel: () => Promise<void>;
}) {
  const t = useTranslations("spaOnline");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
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
        <span className="text-muted-foreground">{t("done.reference")}</span>{" "}
        <span className="font-semibold">{b.ref}</span>, {t("guestCount", { count: b.party })}
      </p>
      <ul className="flex flex-col gap-2">
        {(b.items ?? []).map((i) => (
          <li key={i.starts_at + i.name}>
            <span className="font-semibold">{i.name}</span>, {dateText(i.starts_at)},{" "}
            {timeText(i.starts_at)}, {t("minutes", { minutes: i.minutes })}
          </li>
        ))}
      </ul>
      {b.status === "cancelled" ? null : (
        <p>
          {t("total", { price: formatPence(b.total_pence) })}. {t("payAtSpa")}
        </p>
      )}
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
                  setBusy(true);
                  await onCancel();
                  setBusy(false);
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
