"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Eye, EyeOff, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useKeep } from "@/components/forms/use-keep";
import { issueStaffClockPin, showMyClockPin, showStaffClockPin } from "../actions";

/**
 * A clock-in PIN, hidden until asked for. Without membershipId it is the signed-in
 * person's own PIN; with it, a time manager's view of someone else's (each reveal and
 * each new PIN is written to the audit log by the database).
 */
export function ClockPinCard({
  orgSlug,
  membershipId,
  name,
}: {
  orgSlug: string;
  membershipId?: string;
  name?: string;
}) {
  const t = useTranslations("time.pinCard");
  const keep = useKeep();
  const [pin, setPin] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const show = () =>
    start(async () => {
      const result = membershipId
        ? await keep(() => showStaffClockPin({ orgSlug, membershipId }), { repeatable: true })
        : await keep(() => showMyClockPin({ orgSlug }), { repeatable: true });
      if (result.status === "success" && result.value) {
        setPin(result.value);
        setMessage(null);
      } else {
        setMessage({ tone: "error", text: result.message || t("failed") });
      }
    });

  const reissue = () => {
    if (!membershipId || !window.confirm(t("confirmIssue", { name: name ?? "" }))) return;
    start(async () => {
      const result = await keep(() => issueStaffClockPin({ orgSlug, membershipId }));
      if (result.status === "success" && result.value) {
        setPin(result.value);
        setMessage({ tone: "ok", text: result.message ?? t("issued") });
      } else {
        setMessage({ tone: "error", text: result.message || t("failed") });
      }
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-4">
        <p
          className="font-mono text-3xl font-semibold tracking-[0.4em] tabular-nums"
          aria-label={pin ? t("pinIs", { pin: pin.split("").join(" ") }) : t("hiddenLabel")}
        >
          {pin ?? "••••"}
        </p>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => (pin ? setPin(null) : show())}
          disabled={pending}
          aria-busy={pending}
        >
          {pin ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
          {pin ? t("hide") : t("show")}
        </Button>
        {membershipId ? (
          <Button type="button" variant="ghost" size="sm" onClick={reissue} disabled={pending}>
            <RefreshCw aria-hidden />
            {t("issue")}
          </Button>
        ) : null}
      </div>
      <p className="text-muted-foreground text-sm">
        {membershipId ? t("managerHint") : t("ownHint")}
      </p>
      {message ? (
        <p
          role={message.tone === "error" ? "alert" : "status"}
          className={message.tone === "error" ? "text-danger text-sm" : "text-success text-sm"}
        >
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
