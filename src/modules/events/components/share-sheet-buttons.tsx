"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { buttonVariants } from "@/components/ui/button";
import { logSheetShared } from "../actions";
import { sheetMailText, sheetMailto } from "../share";

type Props = {
  orgSlug: string;
  eventId: string;
  /** The issued version on screen: the one that is logged and linked. */
  version: number;
  /** Path of the sheet page, e.g. /app/oakmere/events/<id>/sheet (the link is built on this origin). */
  sheetPath: string;
  title: string;
  startsAt: string;
  endsAt: string;
  room: string | null;
  guests: number;
  labels: { email: string; pdf: string };
};

/** How long a press waits for the record before sharing anyway. */
export const SHARE_LOG_TIMEOUT_MS = 3000;

/**
 * Records the share first, but never stops the person sharing: a failed or slow record (over
 * SHARE_LOG_TIMEOUT_MS) lets the share go ahead.
 */
export async function recordShare(
  log: () => Promise<unknown>,
  timeoutMs = SHARE_LOG_TIMEOUT_MS,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      log(),
      new Promise((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } catch {
    // The share goes ahead: nothing here is shown or logged beyond the server's error code.
  } finally {
    clearTimeout(timer);
  }
}

/** Email sheet and Print or save as PDF, for sheet writers and managers only. */
export function ShareSheetButtons(props: Props) {
  const { orgSlug, eventId, version } = props;
  const text = sheetMailText(useTranslations("events.share.mail"));
  // One press at a time: a second press while the first is being recorded does nothing.
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  async function share(via: "email" | "pdf", then: () => void) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      await recordShare(() => logSheetShared({ orgSlug, eventId, version, via }));
      then();
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  // The page writes the hint itself, under its title.
  const hintId = `share-hint-${eventId}`;
  // The link carries this browser's address; empty until mounted so the server and first paint agree.
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );
  const mailto = (base: string) =>
    sheetMailto(
      {
        title: props.title,
        startsAt: props.startsAt,
        endsAt: props.endsAt,
        room: props.room,
        guests: props.guests,
        version,
        url: `${base}${props.sheetPath}`,
      },
      text,
    );
  const cls = (v: "secondary") => buttonVariants({ variant: v }) + " print:hidden";
  return (
    <div className="flex flex-wrap gap-2 print:hidden">
      <a
        className={cls("secondary")}
        href={mailto(origin)}
        aria-describedby={hintId}
        aria-disabled={pending || undefined}
        onClick={(ev) => {
          ev.preventDefault();
          void share("email", () => {
            window.location.href = mailto(window.location.origin);
          });
        }}
      >
        {props.labels.email}
      </a>
      <button
        type="button"
        className={cls("secondary")}
        aria-describedby={hintId}
        disabled={pending}
        onClick={() => void share("pdf", () => window.print())}
      >
        {props.labels.pdf}
      </button>
    </div>
  );
}
