"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CloudOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { useNotice } from "@/components/forms/notices";
import { saveCleaningSignoff, saveTemperature } from "../actions";
import { OUTBOX_EVENT, foodSafetyOutbox, type FoodSafetyEntry } from "../outbox";

async function send(entry: FoodSafetyEntry) {
  const result =
    entry.kind === "temperature" ? await saveTemperature(entry) : await saveCleaningSignoff(entry);
  return { ok: result.status !== "error", error: result.message, retry: result.retry };
}

/**
 * Shows when the device is offline and how many food safety records are waiting
 * on it, and sends them when the connection returns (or on "Send now").
 */
export function OfflineSync({ userId }: { userId: string }) {
  const t = useTranslations("foodSafety.offline");
  const router = useRouter();
  const notice = useNotice();
  const [online, setOnline] = useState(true);
  const [queued, setQueued] = useState(0);
  const [sending, setSending] = useState(false);
  const [rejected, setRejected] = useState<{ label: string; error: string }[]>([]);

  const refresh = useCallback(() => setQueued(foodSafetyOutbox.read(userId).length), [userId]);

  const flush = useCallback(async () => {
    if (!navigator.onLine || foodSafetyOutbox.read(userId).length === 0) return;
    setSending(true);
    const result = await foodSafetyOutbox.flush(userId, send);
    setSending(false);
    refresh();
    if (result.sent > 0) {
      notice?.(t("synced", { count: result.sent }));
      router.refresh();
    }
    if (result.rejected.length) {
      setRejected((r) => [
        ...r,
        ...result.rejected.map(({ entry, error }) => ({
          label: entry.kind === "temperature" ? entry.equipmentName : entry.title,
          error,
        })),
      ]);
    }
  }, [userId, refresh, notice, t, router]);

  useEffect(() => {
    // Follow the browser's connection state and the outbox from mount onwards.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOnline(navigator.onLine);
    refresh();
    void flush();
    const goOnline = () => {
      setOnline(true);
      void flush();
    };
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    window.addEventListener(OUTBOX_EVENT, refresh);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
      window.removeEventListener(OUTBOX_EVENT, refresh);
    };
  }, [flush, refresh]);

  if (online && queued === 0 && rejected.length === 0) return null;
  return (
    <div className="flex flex-col gap-3" aria-live="polite">
      {!online ? (
        <Alert tone="warning" title={t("title")}>
          {t("body")}
        </Alert>
      ) : null}
      {queued > 0 ? (
        <Alert tone="info">
          <span className="flex flex-wrap items-center gap-2">
            <CloudOff className="size-4" aria-hidden />
            {t("queued", { count: queued })}
            {online ? (
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto px-0"
                disabled={sending}
                onClick={() => void flush()}
              >
                {t("sendNow")}
              </Button>
            ) : null}
          </span>
        </Alert>
      ) : null}
      {rejected.length ? (
        <Alert tone="danger" title={t("rejectedTitle")}>
          <ul className="list-disc pl-5">
            {rejected.map((r, i) => (
              <li key={i}>
                {r.label}: {r.error}
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}
    </div>
  );
}
