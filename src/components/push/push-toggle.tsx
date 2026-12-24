"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { BellOff, BellRing, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { IconCircle } from "@/components/ui/icon-circle";
import { Alert } from "@/components/ui/feedback";
import { base64UrlToBytes, VAPID_PUBLIC_KEY } from "@/lib/push";
import { removePushSubscription, savePushSubscription } from "@/core/push-actions";

type State =
  "checking" | "unsupported" | "install-first" | "blocked" | "off" | "on" | "working" | "error";

function isIos() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

async function currentSubscription() {
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** "Turn on notifications on this phone": subscribes this device to Web Push. */
export function PushToggle({
  inBox = false,
}: {
  /** Drawn as a part of another box, without a box or symbol of its own. */
  inBox?: boolean;
}) {
  const t = useTranslations("push");
  const [state, setState] = useState<State>("checking");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const decide = async (): Promise<State> => {
      const supported =
        "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      if (!supported) return isIos() && !isStandalone() ? "install-first" : "unsupported";
      if (Notification.permission === "denied") return "blocked";
      const sub = await currentSubscription();
      if (!sub) return "off";
      // The browser's subscription may still be linked to someone who used this
      // device before; saving it again links it to whoever is signed in now.
      const json = sub.toJSON();
      const saved = await savePushSubscription({
        endpoint: json.endpoint,
        keys: json.keys,
        userAgent: navigator.userAgent.slice(0, 300),
      });
      return saved.ok ? "on" : "off";
    };
    decide()
      .then((s) => !cancelled && setState(s))
      .catch(() => !cancelled && setState("unsupported"));
    return () => {
      cancelled = true;
    };
  }, []);

  async function turnOn() {
    setState("working");
    setError(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "blocked" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToBytes(VAPID_PUBLIC_KEY),
        }));
      const json = sub.toJSON();
      const result = await savePushSubscription({
        endpoint: json.endpoint,
        keys: json.keys,
        userAgent: navigator.userAgent.slice(0, 300),
      });
      if (!result.ok) {
        await sub.unsubscribe();
        setError(result.error);
        setState("error");
        return;
      }
      setState("on");
    } catch {
      setError(t("errors.generic"));
      setState("error");
    }
  }

  async function turnOff() {
    setState("working");
    setError(null);
    try {
      const sub = await currentSubscription();
      if (sub) {
        await removePushSubscription(sub.endpoint);
        await sub.unsubscribe();
      }
      setState("off");
    } catch {
      setError(t("errors.generic"));
      setState("error");
    }
  }

  const Wrap = inBox ? "section" : Card;
  const Heading = inBox ? "h3" : "h2";
  return (
    <Wrap
      role="region"
      aria-labelledby="push-title"
      className={
        inBox
          ? "border-border flex flex-col gap-3 border-t px-5 py-4"
          : "flex flex-col gap-3 p-(--card-pad)"
      }
    >
      <div className="flex items-start gap-3">
        {inBox ? null : <IconCircle icon={BellRing} size="sm" />}
        <div className="flex-1">
          <Heading id="push-title" className={inBox ? "font-bold" : "font-semibold"}>
            {t("title")}
          </Heading>
          <p className="text-muted-foreground text-sm" aria-live="polite">
            {state === "on"
              ? t("on")
              : state === "blocked"
                ? t("blocked")
                : state === "unsupported"
                  ? t("unsupported")
                  : state === "install-first"
                    ? t("installFirst")
                    : t("off")}
          </p>
        </div>
      </div>
      {error ? <Alert tone="warning">{error}</Alert> : null}
      {state === "off" || state === "error" ? (
        <Button type="button" onClick={() => void turnOn()} className="self-start">
          <BellRing aria-hidden />
          {t("turnOn")}
        </Button>
      ) : null}
      {state === "on" ? (
        <Button
          type="button"
          variant="secondary"
          onClick={() => void turnOff()}
          className="self-start"
        >
          <BellOff aria-hidden />
          {t("turnOff")}
        </Button>
      ) : null}
      {state === "working" || state === "checking" ? (
        <Button type="button" disabled aria-busy className="self-start">
          <Loader2 className="animate-spin" aria-hidden />
          {t("working")}
        </Button>
      ) : null}
      <p className="text-muted-foreground text-xs">{t("privacy")}</p>
    </Wrap>
  );
}
