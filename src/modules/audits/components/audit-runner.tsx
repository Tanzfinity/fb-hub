"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  CloudOff,
  Loader2,
  Minus,
  RefreshCw,
  X,
} from "lucide-react";
import { Alert, Badge } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/client";
import { compressImage } from "@/lib/images";
import { cn } from "@/lib/utils";
import { recordAnswer, submitAudit } from "../actions";
import { groupBySection, scoreAudit, type AnswerResult } from "../constants";
import { auditOutbox, type AuditOutboxEntry } from "../outbox";

export type RunnerQuestion = {
  id: string;
  section: string;
  label: string;
  guidance: string | null;
  weight: number;
  critical: boolean;
  photo_on_fail: boolean;
};

export type RunnerAnswer = {
  result: AnswerResult;
  note: string | null;
  photoPath: string | null;
  photoUrl?: string | null;
  actionOwner: string | null;
  actionDueOn: string | null;
};

type State = RunnerAnswer & {
  status: "saving" | "saved" | "offline" | "error";
  error?: string;
};

export function AuditRunner({
  orgSlug,
  orgId,
  userId,
  runId,
  passMark,
  today,
  questions,
  initialAnswers,
  people,
}: {
  orgSlug: string;
  orgId: string;
  userId: string;
  runId: string;
  passMark: number;
  today: string;
  questions: RunnerQuestion[];
  initialAnswers: Record<string, RunnerAnswer>;
  people: { userId: string; name: string }[];
}) {
  const t = useTranslations("audits.runner");
  const ta = useTranslations("audits");
  const [answers, setAnswers] = useState<Record<string, State>>(() =>
    Object.fromEntries(
      Object.entries(initialAnswers).map(([id, a]) => [id, { ...a, status: "saved" as const }]),
    ),
  );
  const [notes, setNotes] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(initialAnswers).map(([id, a]) => [id, a.note ?? ""])),
  );
  const [online, setOnline] = useState(true);
  const [queued, setQueued] = useState(0);
  const [summary, setSummary] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, startSubmit] = useTransition();

  const patch = (id: string, value: Partial<State>) =>
    setAnswers((a) => ({ ...a, [id]: { ...a[id], ...value } as State }));

  const refreshQueue = useCallback(() => {
    setQueued(auditOutbox.read(userId).filter((e) => e.runId === runId).length);
  }, [userId, runId]);

  const send = useCallback(async (entry: AuditOutboxEntry) => {
    const result = await recordAnswer(entry);
    return { ok: result.status === "success", error: result.message, retry: result.retry };
  }, []);

  const flush = useCallback(async () => {
    if (!navigator.onLine) return;
    const result = await auditOutbox.flush(userId, send);
    for (const r of result.rejected) {
      if (r.entry.runId === runId) patch(r.entry.questionId, { status: "error", error: r.error });
    }
    const left = auditOutbox.read(userId);
    setAnswers((a) => {
      const next = { ...a };
      for (const [id, s] of Object.entries(next)) {
        if (s.status === "offline" && !left.some((e) => e.questionId === id)) {
          next[id] = { ...s, status: "saved" };
        }
      }
      return next;
    });
    refreshQueue();
  }, [userId, runId, send, refreshQueue]);

  useEffect(() => {
    // Follow the browser's connection state and send anything left from earlier.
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

  async function save(q: RunnerQuestion, value: Partial<RunnerAnswer>) {
    const prev = answers[q.id];
    const next: RunnerAnswer = {
      result: value.result ?? prev?.result ?? "pass",
      note: value.note !== undefined ? value.note : (prev?.note ?? null),
      photoPath: value.photoPath !== undefined ? value.photoPath : (prev?.photoPath ?? null),
      photoUrl: value.photoUrl !== undefined ? value.photoUrl : prev?.photoUrl,
      actionOwner:
        value.actionOwner !== undefined ? value.actionOwner : (prev?.actionOwner ?? null),
      actionDueOn:
        value.actionDueOn !== undefined ? value.actionDueOn : (prev?.actionDueOn ?? null),
    };
    const fail = next.result === "fail";
    const entry: AuditOutboxEntry = {
      orgSlug,
      runId,
      questionId: q.id,
      result: next.result,
      note: next.note?.trim() || null,
      photoPath: next.photoPath,
      actionOwner: fail ? next.actionOwner : null,
      actionDueOn: fail ? next.actionDueOn : null,
      clientId: crypto.randomUUID(),
      answeredAt: new Date().toISOString(),
    };
    if (!navigator.onLine) {
      auditOutbox.add(userId, entry);
      patch(q.id, { ...next, status: "offline", error: undefined });
      refreshQueue();
      return;
    }
    patch(q.id, { ...next, status: "saving", error: undefined });
    try {
      const result = await send(entry);
      if (result.ok) patch(q.id, { status: "saved" });
      else patch(q.id, { status: "error", error: result.error });
    } catch {
      auditOutbox.add(userId, entry);
      patch(q.id, { status: "offline" });
      refreshQueue();
    }
  }

  async function uploadPhoto(q: RunnerQuestion, file: File) {
    if (!navigator.onLine) {
      patch(q.id, { status: "error", error: t("photoNeedsConnection") });
      return;
    }
    patch(q.id, { status: "saving", error: undefined });
    try {
      const blob = await compressImage(file);
      const path = `${orgId}/${userId}/${crypto.randomUUID()}.jpg`;
      const { error } = await createClient()
        .storage.from("audit-photos")
        .upload(path, blob, { contentType: "image/jpeg", upsert: false });
      if (error) throw error;
      await save(q, { photoPath: path, photoUrl: URL.createObjectURL(blob) });
    } catch {
      patch(q.id, { status: "error", error: t("photoFailed") });
    }
  }

  const answered = questions.filter((q) => answers[q.id]).length;
  const photosMissing = questions.filter(
    (q) => q.photo_on_fail && answers[q.id]?.result === "fail" && !answers[q.id]?.photoPath,
  ).length;
  const score = scoreAudit(
    questions
      .filter((q) => answers[q.id])
      .map((q) => ({ result: answers[q.id].result, weight: q.weight, critical: q.critical })),
    passMark,
  );
  const failures = questions.filter((q) => answers[q.id]?.result === "fail").length;
  const ready = answered === questions.length && photosMissing === 0 && queued === 0 && online;

  function submit() {
    setSubmitError(null);
    startSubmit(async () => {
      const result = await submitAudit({ orgSlug, runId, summary });
      if (result?.status === "error") setSubmitError(result.message ?? null);
    });
  }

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

      <div
        className="bg-surface shadow-card sticky top-(--app-header-h) z-10 rounded-(--radius-box) border border-(--card-edge) px-4 py-3"
        aria-live="polite"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
          <span>{t("progress", { done: answered, total: questions.length })}</span>
          <span className="flex items-center gap-2">
            {score.pct !== null ? (
              <span>{t("runningScore", { pct: score.pct, mark: passMark })}</span>
            ) : (
              <span className="text-muted-foreground">{t("passMark", { mark: passMark })}</span>
            )}
            {score.criticalFailed ? <Badge tone="danger">{ta("criticalFailed")}</Badge> : null}
          </span>
        </div>
        <div className="bg-surface-muted mt-2 h-2 overflow-hidden rounded-full">
          <div
            className="bg-primary h-full rounded-full transition-all"
            style={{
              width: `${questions.length ? (answered / questions.length) * 100 : 0}%`,
            }}
          />
        </div>
      </div>

      {groupBySection(questions).map((group) => (
        <section key={group.section} className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">{group.section}</h2>
          <ol className="flex flex-col gap-3">
            {group.items.map((q) => {
              const a = answers[q.id];
              const fail = a?.result === "fail";
              const number = questions.indexOf(q) + 1;
              return (
                <li
                  key={q.id}
                  className={cn(
                    "bg-surface shadow-card rounded-(--radius-box) border border-(--card-edge) p-4 sm:p-5",
                    fail && "border-danger",
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold">
                        <span className="text-muted-foreground mr-2 text-sm">{number}.</span>
                        {q.label}
                      </p>
                      <p className="mt-1 flex flex-wrap gap-1.5">
                        {q.critical ? <Badge tone="danger">{ta("critical")}</Badge> : null}
                        <Badge>{ta("weight", { weight: q.weight })}</Badge>
                        {q.photo_on_fail ? <Badge>{ta("photoOnFail")}</Badge> : null}
                      </p>
                      {q.guidance ? (
                        <p className="text-muted-foreground mt-1 text-sm">{q.guidance}</p>
                      ) : null}
                    </div>
                    <SaveStatus state={a} />
                  </div>

                  <div
                    className="mt-3 grid grid-cols-3 gap-2"
                    role="group"
                    aria-label={t("answerFor", { label: q.label })}
                  >
                    {(["pass", "fail", "na"] as const).map((r) => {
                      const Icon = r === "pass" ? Check : r === "fail" ? X : Minus;
                      const selected = a?.result === r;
                      return (
                        <Button
                          key={r}
                          type="button"
                          className="h-12 px-2 sm:h-12"
                          variant={
                            selected ? (r === "fail" ? "destructive" : "primary") : "secondary"
                          }
                          aria-pressed={selected}
                          onClick={() => void save(q, { result: r })}
                        >
                          <Icon aria-hidden />
                          {ta(`results.${r}`)}
                        </Button>
                      );
                    })}
                  </div>

                  {a ? (
                    <div className="mt-3 flex flex-col gap-3">
                      <div className="flex flex-col gap-2">
                        <Label htmlFor={`note-${q.id}`}>
                          {fail ? t("whatIsWrong") : t("note")}
                          {fail ? null : (
                            <span className="text-muted-foreground ml-1 font-normal">
                              ({t("optional")})
                            </span>
                          )}
                        </Label>
                        <Textarea
                          id={`note-${q.id}`}
                          className="min-h-20"
                          maxLength={1000}
                          value={notes[q.id] ?? ""}
                          onChange={(e) => setNotes((n) => ({ ...n, [q.id]: e.target.value }))}
                          onBlur={() => {
                            const v = (notes[q.id] ?? "").trim();
                            if (v !== (a.note ?? "")) void save(q, { note: v || null });
                          }}
                        />
                      </div>

                      {fail ? (
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="flex flex-col gap-2">
                            <Label htmlFor={`owner-${q.id}`}>{t("actionOwner")}</Label>
                            <Select
                              id={`owner-${q.id}`}
                              value={a.actionOwner ?? ""}
                              onChange={(e) =>
                                void save(q, { actionOwner: e.target.value || null })
                              }
                            >
                              <option value="">{t("ownerMe")}</option>
                              {people
                                .filter((p) => p.userId !== userId)
                                .map((p) => (
                                  <option key={p.userId} value={p.userId}>
                                    {p.name}
                                  </option>
                                ))}
                            </Select>
                          </div>
                          <div className="flex flex-col gap-2">
                            <Label htmlFor={`due-${q.id}`}>{t("actionDue")}</Label>
                            <Input
                              id={`due-${q.id}`}
                              type="date"
                              min={today}
                              value={a.actionDueOn ?? ""}
                              onChange={(e) =>
                                void save(q, { actionDueOn: e.target.value || null })
                              }
                              aria-describedby={`due-hint-${q.id}`}
                            />
                            <p id={`due-hint-${q.id}`} className="text-muted-foreground text-xs">
                              {q.critical ? t("dueDefaultCritical") : t("dueDefault")}
                            </p>
                          </div>
                        </div>
                      ) : null}

                      {fail || a.photoPath ? (
                        <div className="flex flex-col gap-2">
                          {a.photoUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element -- the auditor's own photo
                            <img
                              src={a.photoUrl}
                              alt={t("photoAlt", { label: q.label })}
                              className="max-h-60 w-auto self-start rounded-md object-contain"
                            />
                          ) : a.photoPath ? (
                            <p className="text-muted-foreground text-sm">{t("photoAttached")}</p>
                          ) : null}
                          <label className="border-foreground/15 hover:bg-surface-muted has-focus-visible:outline-ring inline-flex h-12 cursor-pointer items-center justify-center gap-2 self-start rounded-md border px-6 text-sm font-semibold has-focus-visible:outline-2">
                            <Camera className="size-5" aria-hidden />
                            {a.photoPath ? t("retakePhoto") : t("takePhoto")}
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              className="sr-only"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) void uploadPhoto(q, file);
                                e.target.value = "";
                              }}
                            />
                          </label>
                          {fail && q.photo_on_fail && !a.photoPath ? (
                            <p className="text-warning text-sm">{t("photoNeeded")}</p>
                          ) : null}
                        </div>
                      ) : null}

                      {a.status === "error" && a.error ? (
                        <p className="text-danger text-sm" role="alert">
                          {a.error}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>
      ))}

      <section className="bg-surface shadow-card flex flex-col gap-3 rounded-(--radius-box) border border-(--card-edge) p-4 sm:p-5">
        <h2 className="text-lg font-semibold">{t("finishTitle")}</h2>
        <p className="text-muted-foreground text-sm">
          {failures > 0 ? t("finishActions", { count: failures }) : t("finishNoActions")}
        </p>
        <div className="flex flex-col gap-2">
          <Label htmlFor="audit-summary">
            {t("summary")}
            <span className="text-muted-foreground ml-1 font-normal">({t("optional")})</span>
          </Label>
          <Textarea
            id="audit-summary"
            maxLength={2000}
            rows={3}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
          />
        </div>
        {submitError ? <Alert tone="danger">{submitError}</Alert> : null}
        {answered < questions.length ? (
          <p className="text-muted-foreground text-sm">
            {t("left", { count: questions.length - answered })}
          </p>
        ) : null}
        {photosMissing > 0 ? (
          <p className="text-muted-foreground text-sm">
            {t("photosLeft", { count: photosMissing })}
          </p>
        ) : null}
        {queued > 0 ? (
          <p className="text-muted-foreground text-sm">{t("syncBeforeSubmit")}</p>
        ) : null}
        <Button
          type="button"
          size="lg"
          className="w-full sm:w-auto sm:self-start"
          disabled={!ready || submitting}
          onClick={submit}
        >
          {submitting ? (
            <Loader2 className="animate-spin" aria-hidden />
          ) : (
            <CheckCircle2 aria-hidden />
          )}
          {t("submit")}
        </Button>
      </section>
    </div>
  );
}

function SaveStatus({ state }: { state: State | undefined }) {
  const t = useTranslations("audits.runner");
  if (!state) return null;
  switch (state.status) {
    case "saving":
      return (
        <Badge>
          <Loader2 className="animate-spin" aria-hidden />
          {t("saving")}
        </Badge>
      );
    case "saved":
      return (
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
    default:
      return (
        <Badge tone="danger">
          <AlertTriangle aria-hidden />
          {t("notSaved")}
        </Badge>
      );
  }
}
