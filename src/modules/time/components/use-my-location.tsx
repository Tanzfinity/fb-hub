"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { LocateFixed } from "lucide-react";
import { Button } from "@/components/ui/button";
import { currentPosition } from "./geo";

/** Fills the latitude and longitude fields with this device's position. */
export function UseMyLocation({ latId, lngId }: { latId: string; lngId: string }) {
  const t = useTranslations("time.setup");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setMessage(null);
          try {
            const p = await currentPosition();
            const set = (id: string, v: number) => {
              const el = document.getElementById(id) as HTMLInputElement | null;
              if (el) el.value = v.toFixed(6);
            };
            set(latId, p.lat);
            set(lngId, p.lng);
            setMessage(t("located", { accuracy: p.accuracy }));
          } catch {
            setMessage(t("locateFailed"));
          } finally {
            setBusy(false);
          }
        }}
      >
        <LocateFixed aria-hidden />
        {t("useHere")}
      </Button>
      <p className="text-muted-foreground text-sm">{t("useHereHint")}</p>
      {message ? (
        <p className="text-muted-foreground text-xs" role="status">
          {message}
        </p>
      ) : null}
    </div>
  );
}
