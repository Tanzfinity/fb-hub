"use client";

import { useSyncExternalStore } from "react";
import { Mail, Printer } from "lucide-react";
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
  labels: { email: string; pdf: string; pdfHint: string };
};

/** Records the share first, but never stops the person sharing if the record fails. */
async function record(orgSlug: string, eventId: string, version: number, via: "email" | "pdf") {
  try {
    await logSheetShared({ orgSlug, eventId, version, via });
  } catch {
    // The share goes ahead: nothing here is shown or logged beyond the server's error code.
  }
}

/** Email sheet and Print or save as PDF, for sheet writers and managers only. */
export function ShareSheetButtons(props: Props) {
  const { orgSlug, eventId, version } = props;
  const text = sheetMailText(useTranslations("events.share.mail") as never);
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
        onClick={async (ev) => {
          ev.preventDefault();
          await record(orgSlug, eventId, version, "email");
          window.location.href = mailto(window.location.origin);
        }}
      >
        <Mail aria-hidden />
        {props.labels.email}
      </a>
      <button
        type="button"
        className={cls("secondary")}
        title={props.labels.pdfHint}
        onClick={async () => {
          await record(orgSlug, eventId, version, "pdf");
          window.print();
        }}
      >
        <Printer aria-hidden />
        {props.labels.pdf}
      </button>
    </div>
  );
}
