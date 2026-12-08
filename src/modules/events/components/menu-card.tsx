"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, Badge } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/client";
import { addMenu, withdrawMenu } from "../actions";
import {
  MAX_MENU_VERSIONS,
  MENU_ACCEPT,
  checkMenuFile,
  menuLimitReached,
  menuUploadPath,
  menuVisibleTo,
  settleWithdraw,
} from "../menu";
import { MenuOpenButton } from "./menu-open-button";

export type MenuItem = {
  id: string;
  version: number;
  file_name: string;
  size_bytes: number;
  uploaded_by: string | null;
  uploaded_label: string;
  withdrawn_at: string | null;
};

function formatSize(bytes: number): string {
  return bytes >= 1_048_576
    ? `${(bytes / 1_048_576).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** The event's menu: current version, older versions, upload and withdraw. */
export function MenuCard({
  orgSlug,
  orgId,
  eventId,
  userId,
  menus,
  canAttach,
  canWithdrawAny,
  closed,
  failed,
}: {
  orgSlug: string;
  orgId: string;
  eventId: string;
  userId: string;
  menus: MenuItem[];
  /** events.manage or events.menu. */
  canAttach: boolean;
  /** events.manage (otherwise only the uploader may withdraw). */
  canWithdrawAny: boolean;
  closed: boolean;
  failed: boolean;
}) {
  const t = useTranslations("events.menu");
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{ tone: "danger" | "success"; text: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const confirmRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const messageRef = useRef<HTMLDivElement>(null);
  // Where focus goes once the question closes (the focused button unmounts): back to that
  // version's Withdraw button ("Keep it"), or to the result message (WCAG 2.4.3). A ref, read
  // after the next render.
  const returnFocus = useRef<{ to: "withdraw"; id: string } | { to: "message" } | null>(null);
  const [, startRefresh] = useTransition();
  const { current, older } = menuVisibleTo(menus);
  const canChange = canAttach && !closed;
  const full = menuLimitReached(menus);

  useEffect(() => {
    // Move focus to the confirm button when the question opens.
    if (confirming) confirmRef.current?.querySelector("button")?.focus();
  }, [confirming]);

  useEffect(() => {
    const target = returnFocus.current;
    if (!target) return;
    returnFocus.current = null;
    const el =
      target.to === "message"
        ? messageRef.current
        : rootRef.current?.querySelector<HTMLElement>(`[data-withdraw-id="${target.id}"]`);
    el?.focus();
  });

  async function onFile(file: File | undefined) {
    if (!file) return;
    setMessage(null);
    // Checked before uploading, so a refused version never leaves a stored file behind.
    if (closed || full) {
      setMessage({
        tone: "danger",
        text: closed ? t("closedNoUpload") : t("limitReached", { max: MAX_MENU_VERSIONS }),
      });
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    const check = checkMenuFile(file);
    if (check !== "ok") {
      setMessage({ tone: "danger", text: t(check === "type" ? "errors.type" : "errors.size") });
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    setUploading(true);
    try {
      const path = menuUploadPath(orgId, eventId, userId, file.type);
      const { error } = await createClient()
        .storage.from("event-menus")
        .upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw error;
      const result = await addMenu({ orgSlug, eventId, filePath: path, fileName: file.name });
      if (result.status === "success") {
        setMessage({ tone: "success", text: t("added") });
        startRefresh(() => router.refresh());
      } else {
        // The server's reason (a limit, a closed event) says what to do; "Try again" would not.
        setMessage({
          tone: "danger",
          text: result.message ? t("notSavedReason", { reason: result.message }) : t("notSaved"),
        });
      }
    } catch {
      setMessage({ tone: "danger", text: t("notSaved") });
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function withdraw(m: MenuItem) {
    setMessage(null);
    setWithdrawing(true);
    try {
      const result = await settleWithdraw(() => withdrawMenu({ orgSlug, menuId: m.id }));
      if (result.ok) {
        setMessage({ tone: "success", text: t("withdrawn") });
        startRefresh(() => router.refresh());
      } else {
        setMessage({ tone: "danger", text: result.message ?? t("withdrawFailed") });
      }
    } finally {
      returnFocus.current = { to: "message" };
      setWithdrawing(false);
      setConfirming(null);
    }
  }

  const canWithdraw = (m: MenuItem) =>
    canChange && !m.withdrawn_at && (canWithdrawAny || m.uploaded_by === userId);

  function row(m: MenuItem) {
    return (
      <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="font-medium break-words">{m.file_name}</span>
          <span className="text-muted-foreground text-xs">
            {t("versionLine", {
              version: m.version,
              size: formatSize(m.size_bytes),
              who: m.uploaded_label || "—",
            })}
          </span>
        </div>
        {m.withdrawn_at ? <Badge tone="warning">{t("withdrawnBadge")}</Badge> : null}
        <MenuOpenButton
          orgSlug={orgSlug}
          menuId={m.id}
          label={t("open")}
          ariaLabel={t("openVersion", { version: m.version })}
          errorLabel={t("openError")}
          variant={m === current ? "secondary" : "ghost"}
        />
        {canWithdraw(m) && confirming !== m.id ? (
          <Button
            type="button"
            size="sm"
            className="h-11 sm:h-9"
            variant="ghost"
            aria-label={t("withdrawVersion", { version: m.version })}
            data-withdraw-id={m.id}
            onClick={() => setConfirming(m.id)}
          >
            {t("withdraw")}
          </Button>
        ) : null}
        {canWithdraw(m) && confirming === m.id ? (
          // An in-page confirmation (not the browser's confirm box): read out, keyboard-friendly.
          <div
            role="group"
            aria-labelledby={`withdraw-q-${m.id}`}
            className="border-border flex w-full flex-col gap-2 rounded-md border p-3"
          >
            <p id={`withdraw-q-${m.id}`} className="text-sm">
              {t("withdrawConfirm", { version: m.version })}
            </p>
            <div ref={confirmRef} className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                className="h-11 sm:h-9"
                variant="destructive"
                disabled={withdrawing}
                aria-busy={withdrawing}
                onClick={() => void withdraw(m)}
              >
                {t("withdrawYes", { version: m.version })}
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-11 sm:h-9"
                variant="ghost"
                disabled={withdrawing}
                onClick={() => {
                  returnFocus.current = { to: "withdraw", id: m.id };
                  setConfirming(null);
                }}
              >
                {t("withdrawKeep")}
              </Button>
            </div>
          </div>
        ) : null}
      </li>
    );
  }

  return (
    <div ref={rootRef} className="flex flex-col gap-4">
      {failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}
      {message ? (
        <div
          ref={messageRef}
          tabIndex={-1}
          className="focus-visible:outline-ring rounded-md focus-visible:outline-2"
          role={message.tone === "danger" ? "alert" : "status"}
        >
          <Alert tone={message.tone}>{message.text}</Alert>
        </div>
      ) : null}
      {current ? (
        <div>
          <h3 className="text-sm font-semibold">{t("current")}</h3>
          <ul className="divide-border divide-y">{row(current)}</ul>
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">{t("none")}</p>
      )}
      {older.length ? (
        <details className="border-border rounded-md border px-3">
          <summary className="cursor-pointer py-2 text-sm font-medium">
            {t("older", { count: older.length })}
          </summary>
          <ul className="divide-border divide-y">{older.map(row)}</ul>
        </details>
      ) : null}
      {canChange && full ? (
        <p className="text-muted-foreground text-sm">
          {t("limitReached", { max: MAX_MENU_VERSIONS })}
        </p>
      ) : null}
      {canChange && !full ? (
        <div className="flex flex-col gap-2">
          <label className="border-input bg-surface hover:bg-surface-muted has-focus-visible:outline-ring relative flex min-h-12 cursor-pointer items-center justify-center gap-2 self-start rounded-md border-[1.5px] border-dashed px-4 text-sm font-semibold has-focus-visible:outline-2">
            {uploading ? (
              <Loader2 className="size-5 animate-spin" aria-hidden />
            ) : (
              <Upload className="size-5" aria-hidden />
            )}
            {uploading ? t("uploading") : current ? t("replace") : t("upload")}
            <input
              ref={inputRef}
              type="file"
              accept={MENU_ACCEPT}
              className="sr-only"
              disabled={uploading}
              onChange={(e) => void onFile(e.target.files?.[0])}
            />
          </label>
          <p className="text-muted-foreground text-xs">{t("uploadHint")}</p>
        </div>
      ) : null}
      <p className="text-muted-foreground text-xs">{t("note")}</p>
    </div>
  );
}
