"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Input, Label, Textarea } from "@/components/ui/form-controls";
import { useNotice } from "@/components/forms/notices";
import { saveTemperature } from "../actions";
import { isInRange, parseTemperature } from "../format";
import { queueFoodSafetyEntry, type TemperatureEntry } from "../outbox";
import { PhotoField } from "./photo-field";
import { tellStuck } from "@/lib/stuck";

/**
 * Quick reading for one piece of equipment. When the number is outside the
 * limits the form asks what was done; the database opens a corrective action.
 * Without a connection the reading is kept on this device with the time it was
 * taken and sent when the connection returns.
 */
export function TemperatureForm({
  orgSlug,
  orgId,
  userId,
  equipment,
}: {
  orgSlug: string;
  orgId: string;
  userId: string;
  equipment: { id: string; name: string; min_c: number | null; max_c: number | null };
}) {
  const t = useTranslations("foodSafety.temperatures");
  const tOff = useTranslations("foodSafety.offline");
  const notice = useNotice();
  const [value, setValue] = useState("");
  const [actionTaken, setActionTaken] = useState("");
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [photoKey, setPhotoKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const reading = parseTemperature(value);
  const outside = reading !== null && !isInRange(reading, equipment.min_c, equipment.max_c);
  const id = `reading-${equipment.id}`;

  const reset = () => {
    setValue("");
    setActionTaken("");
    setPhotoPath(null);
    setPhotoKey((k) => k + 1);
  };

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const entry: TemperatureEntry = {
      kind: "temperature",
      clientId: crypto.randomUUID(),
      orgSlug,
      equipmentId: equipment.id,
      equipmentName: equipment.name,
      reading: value,
      actionTaken: outside ? actionTaken : "",
      recordedAt: new Date().toISOString(),
      photoPath,
    };
    const queue = () => {
      queueFoodSafetyEntry(userId, entry);
      notice?.(tOff("savedOnDevice"));
      reset();
    };
    if (!navigator.onLine) return queue();
    startTransition(async () => {
      try {
        const result = await saveTemperature(entry);
        // The server could not save it now: kept on this device and sent again, as without a connection.
        if (result.retry) queue();
        else if (result.status === "error") setError(result.message ?? null);
        else {
          notice?.(result.message ?? t("logged"));
          reset();
        }
      } catch (error) {
        tellStuck(error);
        queue(); // the connection dropped while sending
      }
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex w-full flex-col gap-3 md:w-80 md:shrink-0">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="flex items-end gap-2">
        <div className="flex flex-1 flex-col gap-1.5">
          {/* The row beside it already names the equipment. */}
          <Label htmlFor={id} className="sr-only">
            {t("readingFor", { name: equipment.name })}
          </Label>
          <Input
            id={id}
            name="reading"
            inputMode="decimal"
            autoComplete="off"
            required
            placeholder="°C"
            className="tabular-nums"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            aria-invalid={outside || undefined}
          />
        </div>
        <Button
          type="submit"
          size="md"
          variant="secondary"
          disabled={pending}
          aria-busy={pending || undefined}
        >
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {t("log")}
        </Button>
      </div>
      {outside ? (
        <>
          <Alert tone="warning">{t("outsideWarning")}</Alert>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-action`}>{t("actionTaken")}</Label>
            <Textarea
              id={`${id}-action`}
              name="actionTaken"
              rows={2}
              maxLength={500}
              required
              placeholder={t("actionPlaceholder")}
              value={actionTaken}
              onChange={(e) => setActionTaken(e.target.value)}
            />
          </div>
          <PhotoField
            key={photoKey}
            orgId={orgId}
            userId={userId}
            value={photoPath}
            onChange={setPhotoPath}
            compact
          />
        </>
      ) : null}
    </form>
  );
}
