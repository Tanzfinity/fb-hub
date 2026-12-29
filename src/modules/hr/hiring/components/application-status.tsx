"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { formatDate } from "@/core/time";
import type { ApplicationState } from "../page-text";
import { statusAction } from "../public-actions";

type Shown = "loading" | "gone" | "failed" | ApplicationState;

const onHash = (changed: () => void) => {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
};

/** Reads the private part of the link in the browser: it is never in a page address the server logs. */
export function ApplicationStatus() {
  const token = useSyncExternalStore(
    onHash,
    () => window.location.hash.slice(1),
    () => null,
  );
  const [answer, setAnswer] = useState<{ token: string; shown: Shown } | null>(null);
  const load = useCallback(async (value: string, what?: "withdraw" | "keep" | "forget") => {
    const r = await statusAction(value, what).catch(() => ({ ok: false }) as const);
    setAnswer({ token: value, shown: r.ok ? (r.application ?? "gone") : "failed" });
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the answer arrives after the call
    if (token) void load(token);
  }, [token, load]);
  const shown: Shown =
    token === "" ? "gone" : token && answer?.token === token ? answer.shown : "loading";
  return (
    <StatusView shown={shown} act={(what) => (token ? load(token, what) : Promise.resolve())} />
  );
}

export function StatusView({
  shown,
  act,
}: {
  shown: Shown;
  act: (what?: "withdraw" | "keep" | "forget") => Promise<void>;
}) {
  const t = useTranslations("jobPage.own");
  const tp = useTranslations("jobPage");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async (what?: "withdraw" | "keep" | "forget") => {
    setBusy(true);
    await act(what);
    setBusy(false);
    setAsking(false);
  };
  if (shown === "loading")
    return (
      <p role="status" className="text-muted-foreground flex items-center gap-2">
        <Loader2 className="size-4 animate-spin" aria-hidden /> {t("loading")}
      </p>
    );
  if (shown === "gone") return <Alert tone="warning">{t("gone")}</Alert>;
  if (shown === "failed")
    return (
      <div className="flex flex-col items-start gap-3">
        <Alert tone="danger">{t("failed")}</Alert>
        <Button type="button" onClick={() => void run()}>
          {t("retry")}
        </Button>
      </div>
    );
  const a = shown;
  const over = a.state === "hired" || a.state === "not_this_time" || a.state === "withdrew";
  return (
    <div className="flex flex-col gap-5">
      {a.demo ? <Alert live={false}>{tp("demo")}</Alert> : null}
      <div role="status" className="flex flex-col gap-1">
        <h2 className="text-xl font-bold break-words">
          {a.job}, {a.business}
        </h2>
        <p className="text-muted-foreground break-words">
          {a.place}. {t("sentOn", { date: formatDate(a.sent_on) })}
        </p>
        <p className="mt-2 text-lg font-semibold">{t(`states.${a.state}`)}</p>
        {a.interview ? (
          <p className="break-words">
            {t("interview", { date: formatDate(a.interview.on), time: a.interview.at })}
            {a.interview.place ? `, ${a.interview.place}` : ""}
          </p>
        ) : null}
      </div>
      {a.phone ? (
        <p>
          {tp("questions")}{" "}
          <a
            href={`tel:${a.phone.replace(/[^0-9+]/g, "")}`}
            className="text-accent-text font-semibold underline underline-offset-4"
          >
            {a.phone}
          </a>
        </p>
      ) : null}
      {a.state === "hired" ? null : (
        <div className="flex flex-col items-start gap-2 text-sm">
          <p>
            {a.keep_until
              ? t("keptUntil", { date: formatDate(a.keep_until) })
              : t("kept", { months: a.months })}
          </p>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            className="h-auto min-h-11 max-w-full py-2 text-left whitespace-normal"
            onClick={() => void run(a.keep_until ? "forget" : "keep")}
          >
            {a.keep_until ? t("forget") : t("keep")}
          </Button>
        </div>
      )}
      {over ? null : asking ? (
        <div className="flex flex-col gap-3">
          <p className="font-semibold">{t("withdrawAsk")}</p>
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              onClick={() => void run("withdraw")}
            >
              {t("withdrawYes")}
            </Button>
            <Button type="button" variant="secondary" autoFocus onClick={() => setAsking(false)}>
              {t("withdrawNo")}
            </Button>
          </div>
        </div>
      ) : (
        <Button
          type="button"
          variant="secondary"
          className="h-auto min-h-11 max-w-full self-start py-2 text-left whitespace-normal"
          onClick={() => setAsking(true)}
        >
          {t("withdraw")}
        </Button>
      )}
    </div>
  );
}
