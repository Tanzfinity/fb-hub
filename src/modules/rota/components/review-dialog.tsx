"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Send, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useKeep } from "@/components/forms/use-keep";
import { Alert } from "@/components/ui/feedback";
import { Textarea } from "@/components/ui/form-controls";
import type { ActionResult } from "@/core/action-result";
import { formatDate } from "@/core/time";
import { publishRotaWeek, reviewRotaChanges, type BoardReview } from "../board-actions";
import type { Issue } from "../checks";
import type { ServerOp } from "../draft";
import { reviewWait } from "../publish-state";

/**
 * The checks before saving draft changes (mode "save") or publishing a week
 * (mode "publish"). Shows what will happen, every problem with an explanation
 * and its level, asks for a reason where an override is allowed, and asks for
 * confirmation before published shifts change. The server checks again.
 */
export function ReviewDialog({
  orgSlug,
  locationId,
  week,
  mode,
  changes = [],
  summary,
  counts,
  names,
  days,
  onClose,
  onDone,
}: {
  orgSlug: string;
  locationId: string;
  week: string;
  mode: "save" | "publish";
  changes?: ServerOp[];
  summary?: {
    added: number;
    changed: number;
    removed: number;
    daysOff: number;
    leave: number;
    publishedTouched: number;
  };
  /** What publishing will announce. */
  counts?: { drafts: number; changed: number; removed: number };
  names: Map<string, string>;
  days: { date: string; label: string }[];
  onClose: () => void;
  onDone: (message: string | undefined) => void;
}) {
  const t = useTranslations("rota.board");
  const keep = useKeep();
  const tw = useTranslations("rota.warnings");
  const tr = useTranslations("rota");
  const ref = useRef<HTMLDialogElement>(null);
  const [review, setReview] = useState<BoardReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [confirmed, setConfirmed] = useState(false);
  const [pending, start] = useTransition();
  // Set when the change is saved; onDone runs once the action's transition has
  // finished, so the page refresh that follows is not lost in it.
  const [done, setDone] = useState<{ message?: string } | null>(null);
  useEffect(() => {
    if (done && !pending) onDone(done.message);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, pending]);

  const call = (final: boolean) =>
    mode === "save"
      ? reviewRotaChanges({ orgSlug, locationId, week, changes, reasons, confirmed, save: final })
      : publishRotaWeek({ orgSlug, locationId, week, reasons, confirmed: final });

  useEffect(() => {
    ref.current?.showModal();
    let live = true;
    start(async () => {
      const r: ActionResult = await keep(() => call(false), { repeatable: true });
      if (!live) return;
      if (r.status === "error" && !r.data) setError(r.message || t("errors.generic"));
      else setReview(r.data as BoardReview);
    });
    return () => {
      live = false;
    };
    // Load once, when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = () =>
    start(async () => {
      setError(null);
      const r = await keep(() => call(true), { repeatable: mode === "publish" });
      if (r.status === "success") return setDone({ message: r.message });
      if (r.data) setReview(r.data as BoardReview);
      setError(r.message || (r.data ? null : t("errors.generic")));
    });

  const dayLabel = (d: string | null) =>
    d ? (days.find((x) => x.date === d)?.label ?? formatDate(d)) : "";
  // Keys chosen at run time from the rule name (all exist in the messages file).
  const say = (fn: unknown, key: string, values: Record<string, string | number>) =>
    (fn as (k: string, v: Record<string, string | number>) => string)(key, values);
  const describe = (i: Issue) => {
    const who = i.membershipId ? (names.get(i.membershipId) ?? t("someone")) : t("everyone");
    const what =
      i.rule in WT_KEYS
        ? say(tw, i.rule, { value: i.value ?? 0, detail: i.detail ?? "" })
        : say(t, `issue.${i.rule}`, { value: i.value ?? 0, detail: i.detail ?? "" });
    return [who, dayLabel(i.date), what].filter(Boolean).join(" · ");
  };

  const issues = review?.issues ?? [];
  const blocked = issues.filter((i) => i.level === "block");
  const needReason = issues.filter((i) => i.level === "override");
  const warnings = issues.filter((i) => i.level === "warn");
  const missing = needReason.some((i) => (reasons[i.key] ?? "").trim().length < 3);
  const needsConfirm = mode === "publish" || (review?.publishedTouched ?? 0) > 0;
  const canSubmit =
    !!review &&
    !pending &&
    blocked.length === 0 &&
    (needReason.length === 0 || (review.canOverride && !missing)) &&
    (!needsConfirm || confirmed);

  const wait = review
    ? reviewWait({
        blocked: blocked.length > 0,
        noOverride: needReason.length > 0 && !review.canOverride,
        missing,
        unticked: needsConfirm && !confirmed,
      })
    : null;

  const issueList = (items: Issue[], tone: "danger" | "warning" | "info") => (
    <ul className="flex flex-col gap-2">
      {items.map((i) => (
        <li key={i.key} className="border-border rounded-md border p-2 text-sm">
          <p className={tone === "danger" ? "text-danger font-semibold" : "font-semibold"}>
            {describe(i)}
          </p>
          <p className="text-muted-foreground text-xs">{say(t, `explain.${i.rule}`, {})}</p>
          {i.level === "override" && review?.canOverride ? (
            <label className="mt-2 flex flex-col gap-1 text-xs font-semibold">
              {t("reasonLabel")}
              <Textarea
                rows={2}
                maxLength={300}
                value={reasons[i.key] ?? ""}
                onChange={(e) => setReasons((r) => ({ ...r, [i.key]: e.target.value }))}
              />
            </label>
          ) : null}
        </li>
      ))}
    </ul>
  );

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="review-title"
      className="bg-surface text-foreground border-border m-auto w-[min(40rem,calc(100vw-2rem))] rounded-lg border p-0 shadow-xl backdrop:bg-black/40"
    >
      <div className="flex max-h-[85vh] flex-col gap-4 overflow-y-auto p-5">
        <h2 id="review-title" className="text-lg font-semibold">
          {mode === "save" ? t("reviewTitle") : t("publishTitle")}
        </h2>
        {mode === "save" && summary ? (
          <p className="text-sm">
            {t("summaryLine", {
              added: summary.added,
              changed: summary.changed,
              removed: summary.removed,
              other: summary.daysOff + summary.leave,
            })}
          </p>
        ) : null}
        {mode === "publish" && counts ? (
          <p className="text-sm">{t("publishSummary", counts)}</p>
        ) : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {!review && !error ? (
          <p className="text-muted-foreground text-sm">{t("checking")}</p>
        ) : null}
        {review ? (
          <>
            {issues.length === 0 ? <Alert tone="success">{t("noIssues")}</Alert> : null}
            {blocked.length ? (
              <section className="flex flex-col gap-2">
                <h3 className="text-danger text-sm font-semibold">
                  {t("levels.block", { n: blocked.length })}
                </h3>
                {issueList(blocked, "danger")}
              </section>
            ) : null}
            {needReason.length ? (
              <section className="flex flex-col gap-2">
                <h3 className="text-warning text-sm font-semibold">
                  {t("levels.override", { n: needReason.length })}
                </h3>
                {!review.canOverride ? (
                  <Alert tone="warning">{t("noOverridePermission")}</Alert>
                ) : null}
                {issueList(needReason, "warning")}
              </section>
            ) : null}
            {warnings.length ? (
              <section className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold">
                  {t("levels.warn", { n: warnings.length })}
                </h3>
                {issueList(warnings, "info")}
              </section>
            ) : null}
            {needsConfirm ? (
              <label className="border-border flex items-start gap-2 rounded-md border p-3 text-sm">
                <input
                  data-controlled={confirmed}
                  type="checkbox"
                  className="accent-primary mt-0.5 size-4"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                {mode === "save"
                  ? t("confirmPublished", { n: review.publishedTouched })
                  : t("confirmPublish")}
              </label>
            ) : null}
            {review.elsewhere ? <p className="text-sm">{tr("hoursElsewhere")}</p> : null}
            <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
          </>
        ) : null}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {wait ? (
            <p id="review-wait" className="text-muted-foreground mr-auto text-sm">
              {t(`wait.${wait}`)}
            </p>
          ) : null}
          <Button variant="secondary" onClick={() => ref.current?.close()}>
            {t("cancel")}
          </Button>
          <Button
            onClick={submit}
            disabled={!canSubmit}
            aria-describedby={wait ? "review-wait" : undefined}
          >
            {mode === "save" ? <Save aria-hidden /> : <Send aria-hidden />}
            {mode === "save" ? t("saveChanges") : t("publishNow")}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

const WT_KEYS = {
  rest_between: 1,
  break: 1,
  weekly_rest: 1,
  over_48_week: 1,
  average_48: 1,
  on_leave: 1,
  unavailable: 1,
  young_daily_hours: 1,
  young_weekly_hours: 1,
  young_rest_between: 1,
  young_weekly_rest: 1,
  young_break: 1,
  young_night_core: 1,
  young_night_edge: 1,
  under_16: 1,
};
