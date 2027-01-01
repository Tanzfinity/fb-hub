"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Coffee, LogIn, LogOut, MapPin, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { useNotice } from "@/components/forms/notices";
import { useKeep } from "@/components/forms/use-keep";
import { clockAction } from "../actions";
import { currentPosition } from "./geo";

type Action = "in" | "break_start" | "break_end" | "out";

/**
 * Clock in and out on your own phone after scanning the property's QR code.
 * The phone's location is read once for each press and sent with it.
 */
export function ClockPanel({
  orgSlug,
  locationId,
  code,
  state,
  since,
}: {
  orgSlug: string;
  locationId: string;
  code: string;
  state: "in" | "break" | "out";
  /** "HH:mm" when clocked in. */
  since: string | null;
}) {
  const t = useTranslations("time.clock");
  const keep = useKeep();
  const notice = useNotice();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<"idle" | "locating" | "saving">("idle");
  const [, start] = useTransition();

  const press = async (action: Action) => {
    setError(null);
    setStep("locating");
    let pos;
    try {
      pos = await currentPosition();
    } catch (e) {
      setStep("idle");
      setError((e as Error).message === "denied" ? t("locationDenied") : t("locationUnavailable"));
      return;
    }
    setStep("saving");
    const result = await keep(
      () =>
        clockAction({
          orgSlug,
          locationId,
          action,
          code,
          lat: pos.lat,
          lng: pos.lng,
          accuracy: pos.accuracy,
        }),
      { lost: t("lost") },
    );
    setStep("idle");
    if (result.status === "error") setError(result.message || t("failed"));
    else {
      if (result.message) notice?.(result.message);
      start(() => router.refresh());
    }
  };

  const busy = step !== "idle";
  const buttons: { action: Action; label: string; icon: typeof LogIn; primary?: boolean }[] =
    state === "out"
      ? [{ action: "in", label: t("in"), icon: LogIn, primary: true }]
      : state === "break"
        ? [
            { action: "break_end", label: t("breakEnd"), icon: Play, primary: true },
            { action: "out", label: t("out"), icon: LogOut },
          ]
        : [
            { action: "out", label: t("out"), icon: LogOut, primary: true },
            { action: "break_start", label: t("breakStart"), icon: Coffee },
          ];

  return (
    <div className="flex flex-col gap-4">
      <p className="text-2xl font-bold" aria-live="polite">
        {state === "out"
          ? t("stateOut")
          : state === "break"
            ? t("stateBreak")
            : t("stateIn", { since: since ?? "" })}
      </p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="flex flex-col gap-3 sm:flex-row">
        {buttons.map((b) => (
          <Button
            key={b.action}
            size="lg"
            variant={b.primary ? "accent" : "secondary"}
            className="h-16 text-lg sm:flex-1"
            disabled={busy}
            aria-busy={busy}
            onClick={() => press(b.action)}
          >
            <b.icon aria-hidden />
            {b.label}
          </Button>
        ))}
      </div>
      <p className="text-muted-foreground flex items-start gap-2 text-sm">
        <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
        {step === "locating" ? t("locating") : t("locationNote")}
      </p>
    </div>
  );
}
