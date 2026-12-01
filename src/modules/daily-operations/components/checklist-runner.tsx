"use client";

import { useActionState, useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  CloudOff,
  Loader2,
  RefreshCw,
  Thermometer,
} from "lucide-react";
import { Alert, Badge } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/form-controls";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/core/action-result";
import { completeRun, recordResponse } from "../actions";
import { addToOutbox, flushOutbox, readOutbox, type OutboxEntry } from "../outbox";

export type RunnerItem = {
  id: string;
  kind: "check" | "text" | "number" | "temperature" | "photo";
  label: string;
  required: boolean;
  min: number | null;
  max: number | null;
  unit: string | null;
  guidance: string | null;
};

export type RunnerAnswer = {
  valueBool: boolean | null;
  valueText: string | null;
  valueNumber: number | null;
  photoPath: string | null;
  photoUrl?: string | null;
  outOfRange: boolean;
};

type ItemState = RunnerAnswer & {
  status: "idle" | "saving" | "saved" | "offline" | "error";
  error?: string;
};

function answered(a: Partial<RunnerAnswer> | undefined) {
  if (!a) return false;
  return (
    a.valueBool === true ||
    (a.valueNumber !== null && a.valueNumber !== undefined) ||
    !!a.valueText?.trim() ||
    !!a.photoPath
  );
}

async function compressImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return await new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), "image/jpeg", 0.8),
  );
}

export function ChecklistRunner({
  orgSlug,
  orgId,
  userId,
  runId,
  items,
  initialAnswers,
}: {
  orgSlug: string;
  orgId: string;
  userId: string;
  runId: string;
  items: RunnerItem[];
  initialAnswers: Record<string, RunnerAnswer>;
}) {
  const t = useTranslations("checklists.runner");
  const [answers, setAnswers] = useState<Record<string, ItemState>>(() =>
    Object.fromEntries(
      items.map((i) => [
        i.id,
        {
          ...(initialAnswers[i.id] ?? {
            valueBool: null,
            valueText: null,
            valueNumber: null,
            photoPath: null,
            outOfRange: false,
          }),
          status: initialAnswers[i.id] ? "saved" : "idle",
        } as ItemState,
      ]),
    ),
  );
  const [drafts, setDrafts] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      items.map((i) => {
        const a = initialAnswers[i.id];
        return [i.id, a?.valueNumber?.toString() ?? a?.valueText ?? ""];
      }),
    ),
  );
  const [online, setOnline] = useState(true);
  const [queued, setQueued] = useState(0);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [completeState, completeAction] = useActionState<ActionResult, FormData>(completeRun, {});

  const patch = (itemId: string, value: Partial<ItemState>) =>
    setAnswers((a) => ({ ...a, [itemId]: { ...a[itemId], ...value } }));

  const refreshQueue = useCallback(() => {
    setQueued(readOutbox(userId).filter((e) => e.runId === runId).length);
  }, [userId, runId]);

  const flush = useCallback(async () => {
    if (!navigator.onLine) return;
    const result = await flushOutbox(userId, (entry) => recordResponse(entry));
    if (result.sent > 0) setSyncMessage(t("synced", { count: result.sent }));
    for (const r of result.rejected) {
      if (r.entry.runId === runId) patch(r.entry.itemId, { status: "error", error: r.error });
    }
    setAnswers((a) => {
      const next = { ...a };
      for (const [id, s] of Object.entries(next)) {
        if (s.status === "offline" && !readOutbox(userId).some((e) => e.itemId === id)) {
          next[id] = { ...s, status: "saved" };
        }
      }
      return next;
    });
    refreshQueue();
  }, [userId, runId, t, refreshQueue]);

  useEffect(() => {
    // Sync the browser's connection state once on mount, then follow its events.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOnline(navigator.onLine);
    refreshQueue();
    void flush();
    const goOnline = () => {
      setOnline(true);
      void flush();
    };
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, [flush, refreshQueue]);

  async function save(item: RunnerItem, value: Partial<OutboxEntry>) {
    const entry: OutboxEntry = {
      orgSlug,
      runId,
      itemId: item.id,
      clientId: crypto.randomUUID(),
      respondedAt: new Date().toISOString(),
      ...value,
    };
    const local = {
      valueBool: value.valueBool ?? null,
      valueText: value.valueText ?? null,
      valueNumber: value.valueNumber ?? null,
      photoPath: value.photoPath ?? answers[item.id]?.photoPath ?? null,
    };
    const outOfRange =
      local.valueNumber !== null &&
      ((item.min !== null && local.valueNumber < item.min) ||
        (item.max !== null && local.valueNumber > item.max));

    if (!navigator.onLine) {
      addToOutbox(userId, entry);
      patch(item.id, { ...local, outOfRange, status: "offline", error: undefined });
      refreshQueue();
      return;
    }
    patch(item.id, { ...local, outOfRange, status: "saving", error: undefined });
    try {
      const result = await recordResponse(entry);
      if (result.ok)
        patch(item.id, { status: "saved", outOfRange: result.outOfRange || outOfRange });
      else patch(item.id, { status: "error", error: result.error });
    } catch {
      addToOutbox(userId, entry);
      patch(item.id, { status: "offline" });
      refreshQueue();
    }
  }

  async function uploadPhoto(item: RunnerItem, file: File) {
    if (!navigator.onLine) {
      patch(item.id, { status: "error", error: t("photoNeedsConnection") });
      return;
    }
    patch(item.id, { status: "saving", error: undefined });
    try {
      const blob = await compressImage(file);
      const path = `${orgId}/checklists/${runId}/${crypto.randomUUID()}.jpg`;
      const supabase = createClient();
      const { error } = await supabase.storage
        .from("evidence")
        .upload(path, blob, { contentType: "image/jpeg", upsert: false });
      if (error) throw error;
      patch(item.id, { photoUrl: URL.createObjectURL(blob) });
      await save(item, { photoPath: path });
    } catch {
      patch(item.id, { status: "error", error: t("photoFailed") });
    }
  }

  const missing = items.filter((i) => i.required && !answered(answers[i.id])).length;
  const done = items.filter((i) => answered(answers[i.id])).length;

  return (
    <div className="flex flex-col gap-4">
      {!online ? (
        <Alert tone="warning" title={t("offlineTitle")}>
          {t("offlineBody")}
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
                onClick={() => void flush()}
              >
                <RefreshCw aria-hidden />
                {t("syncNow")}
              </Button>
            ) : null}
          </span>
        </Alert>
      ) : null}
      {syncMessage ? <Alert tone="success">{syncMessage}</Alert> : null}

      <div
        className="bg-surface border-border sticky top-16 z-10 rounded-md border p-3 shadow-sm"
        aria-live="polite"
      >
        <div className="flex items-center justify-between text-sm font-semibold">
          <span>{t("progress", { done, total: items.length })}</span>
          {missing > 0 ? (
            <span className="text-muted-foreground">{t("requiredLeft", { count: missing })}</span>
          ) : null}
        </div>
        <div className="bg-surface-muted mt-2 h-2 overflow-hidden rounded-full">
          <div
            className="bg-primary h-full rounded-full transition-all"
            style={{ width: `${items.length ? (done / items.length) * 100 : 0}%` }}
          />
        </div>
      </div>

      <ol className="flex flex-col gap-3">
        {items.map((item, index) => {
          const a = answers[item.id];
          return (
            <li
              key={item.id}
              className={cn(
                "bg-surface border-border rounded-lg border p-4 shadow-sm",
                a.outOfRange && "border-danger",
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold">
                    <span className="text-muted-foreground mr-2 text-sm">{index + 1}.</span>
                    {item.label}
                    {!item.required ? (
                      <span className="text-muted-foreground ml-2 text-xs font-normal">
                        {t("optional")}
                      </span>
                    ) : null}
                  </p>
                  {item.guidance ? (
                    <p className="text-muted-foreground mt-1 text-sm">{item.guidance}</p>
                  ) : null}
                  {(item.kind === "temperature" || item.kind === "number") &&
                  (item.min !== null || item.max !== null) ? (
                    <p className="text-muted-foreground mt-1 text-sm">
                      {t("range", {
                        min: item.min ?? "—",
                        max: item.max ?? "—",
                        unit: item.unit ?? "",
                      })}
                    </p>
                  ) : null}
                </div>
                <ItemStatus state={a} t={t} />
              </div>

              <div className="mt-3">
                {item.kind === "check" ? (
                  <Button
                    type="button"
                    size="lg"
                    variant={a.valueBool ? "primary" : "secondary"}
                    className="w-full sm:w-auto"
                    aria-pressed={!!a.valueBool}
                    onClick={() => void save(item, { valueBool: !a.valueBool })}
                  >
                    <Check aria-hidden />
                    {a.valueBool ? t("done") : t("markDone")}
                  </Button>
                ) : null}

                {item.kind === "temperature" || item.kind === "number" ? (
                  <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const n = Number(drafts[item.id]?.replace(",", "."));
                      if (drafts[item.id]?.trim() && Number.isFinite(n))
                        void save(item, { valueNumber: n });
                    }}
                  >
                    <div className="relative flex-1">
                      {item.kind === "temperature" ? (
                        <Thermometer
                          className="text-muted-foreground absolute top-1/2 left-3 size-5 -translate-y-1/2"
                          aria-hidden
                        />
                      ) : null}
                      <Input
                        inputMode="decimal"
                        aria-label={item.label}
                        className={cn("tabular-nums", item.kind === "temperature" && "pl-10")}
                        value={drafts[item.id] ?? ""}
                        onChange={(e) => setDrafts((d) => ({ ...d, [item.id]: e.target.value }))}
                        placeholder={item.unit ?? ""}
                      />
                    </div>
                    <Button type="submit" size="lg" variant="secondary">
                      {t("record")}
                    </Button>
                  </form>
                ) : null}

                {item.kind === "text" ? (
                  <Textarea
                    aria-label={item.label}
                    className="min-h-20"
                    value={drafts[item.id] ?? ""}
                    maxLength={1000}
                    onChange={(e) => setDrafts((d) => ({ ...d, [item.id]: e.target.value }))}
                    onBlur={() => {
                      const v = drafts[item.id]?.trim() ?? "";
                      if (v !== (a.valueText ?? "")) void save(item, { valueText: v });
                    }}
                  />
                ) : null}

                {item.kind === "photo" ? (
                  <div className="flex flex-col gap-3">
                    {a.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={a.photoUrl}
                        alt={t("photoAlt", { label: item.label })}
                        className="max-h-60 w-auto rounded-md object-contain"
                      />
                    ) : null}
                    <label className="border-foreground/15 hover:bg-surface-muted inline-flex h-12 cursor-pointer items-center justify-center gap-2 self-start rounded-full border px-6 text-sm font-semibold">
                      <Camera className="size-5" aria-hidden />
                      {a.photoPath ? t("retakePhoto") : t("takePhoto")}
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void uploadPhoto(item, file);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  </div>
                ) : null}

                {a.outOfRange ? (
                  <Alert tone="danger" className="mt-3" title={t("outOfRangeTitle")}>
                    {t("outOfRangeBody")}
                  </Alert>
                ) : null}
                {a.status === "error" && a.error ? (
                  <p className="text-danger mt-2 text-sm" role="alert">
                    {a.error}
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>

      <form action={completeAction} className="flex flex-col gap-3">
        <input type="hidden" name="orgSlug" value={orgSlug} />
        <input type="hidden" name="runId" value={runId} />
        {completeState.status === "error" && completeState.message ? (
          <Alert tone="danger" key={completeState.at}>
            {completeState.message}
          </Alert>
        ) : null}
        {queued > 0 ? (
          <p className="text-muted-foreground text-sm">{t("syncBeforeComplete")}</p>
        ) : null}
        <SubmitButton
          disabled={missing > 0 || queued > 0 || !online}
          className="w-full sm:w-auto sm:self-start"
        >
          <CheckCircle2 aria-hidden />
          {t("complete")}
        </SubmitButton>
      </form>
    </div>
  );
}

function ItemStatus({ state, t }: { state: ItemState; t: ReturnType<typeof useTranslations> }) {
  switch (state.status) {
    case "saving":
      return (
        <Badge>
          <Loader2 className="animate-spin" aria-hidden />
          {t("saving")}
        </Badge>
      );
    case "saved":
      return state.outOfRange ? (
        <Badge tone="danger">
          <AlertTriangle aria-hidden />
          {t("outOfRange")}
        </Badge>
      ) : (
        <Badge tone="success">
          <Check aria-hidden />
          {t("saved")}
        </Badge>
      );
    case "offline":
      return (
        <Badge tone="warning">
          <CloudOff aria-hidden />
          {t("onDevice")}
        </Badge>
      );
    case "error":
      return <Badge tone="danger">{t("notSaved")}</Badge>;
    default:
      return null;
  }
}
