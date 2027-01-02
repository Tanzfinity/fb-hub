"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import { useNotice } from "@/components/forms/notices";
import { saveCleaningSignoff } from "../actions";
import { queueFoodSafetyEntry, type CleaningEntry } from "../outbox";
import { PhotoField } from "./photo-field";
import { tellStuck } from "@/lib/stuck";

/**
 * Sign-off for one cleaning period, with an optional photo. A late sign-off
 * needs a note. Offline, the sign-off is kept on this device with the time it
 * was made (so cleaning done on time still counts as on time) and sent later.
 */
export function CleaningSignoff({
  orgSlug,
  orgId,
  userId,
  taskId,
  title,
  periodStart,
  late = false,
}: {
  orgSlug: string;
  orgId: string;
  userId: string;
  taskId: string;
  title: string;
  periodStart: string;
  late?: boolean;
}) {
  const t = useTranslations("foodSafety.cleaning");
  const tOff = useTranslations("foodSafety.offline");
  const notice = useNotice();
  const [note, setNote] = useState("");
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [queued, setQueued] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const fieldId = `${late ? "late" : "signoff"}-${taskId}-${periodStart}`;

  if (queued) {
    return (
      <p className="text-muted-foreground flex items-center gap-2 text-sm" role="status">
        {tOff("savedOnDevice")}
      </p>
    );
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const entry: CleaningEntry = {
      kind: "cleaning",
      clientId: crypto.randomUUID(),
      orgSlug,
      taskId,
      title,
      periodStart,
      note,
      signedAt: new Date().toISOString(),
      photoPath,
    };
    const queue = () => {
      queueFoodSafetyEntry(userId, entry);
      setQueued(true);
    };
    if (!navigator.onLine) return queue();
    startTransition(async () => {
      try {
        const result = await saveCleaningSignoff(entry);
        // The server could not save it now: kept on this device and sent again, as without a connection.
        if (result.retry) queue();
        else if (result.status === "error") setError(result.message ?? null);
        else notice?.(result.message ?? t("signedOff"));
      } catch (error) {
        tellStuck(error);
        queue();
      }
    });
  }

  return (
    <form
      onSubmit={onSubmit}
      className={
        late ? "flex w-full flex-col gap-2 md:w-96 md:shrink-0" : "flex flex-wrap items-start gap-2"
      }
    >
      {error ? (
        <Alert tone="danger" className="w-full">
          {error}
        </Alert>
      ) : null}
      {late ? (
        <Field id={fieldId} label={t("lateNote")}>
          <Input
            name="note"
            required
            minLength={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
      ) : null}
      <div className="flex flex-wrap items-start gap-2">
        <PhotoField
          orgId={orgId}
          userId={userId}
          value={photoPath}
          onChange={setPhotoPath}
          compact
        />
        <Button
          type="submit"
          size="md"
          variant="secondary"
          disabled={pending}
          aria-busy={pending || undefined}
          aria-label={late ? undefined : t("signOffNamed", { name: title })}
        >
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {late ? t("signOffLate") : t("signOff")}
        </Button>
      </div>
    </form>
  );
}
