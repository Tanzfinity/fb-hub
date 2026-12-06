import { formatClock, formatDate } from "@/core/time";

export type SheetMailtoInput = {
  title: string;
  startsAt: string;
  endsAt: string;
  room: string | null;
  guests: number;
  version: number;
  url: string;
};

/** The note's wording (from the en-GB messages, `events.share.mail`), passed in to keep this pure. */
export type SheetMailText = {
  subject: (v: { title: string; date: string; version: number }) => string;
  greeting: string;
  ready: (v: { title: string; version: number }) => string;
  from: (v: { when: string }) => string;
  to: (v: { when: string }) => string;
  room: (v: { room: string }) => string;
  guests: (v: { guests: number }) => string;
  open: (v: { url: string }) => string;
  closing: string;
};

type MailKey =
  "subject" | "greeting" | "ready" | "from" | "to" | "room" | "guests" | "open" | "closing";
/** Satisfied by next-intl's translator for `events.share.mail`, so message keys stay checked. */
type Translate = (key: MailKey, values?: Record<string, string | number>) => string;

/** Builds the wording from a translator for the `events.share.mail` messages. */
export function sheetMailText(t: Translate): SheetMailText {
  return {
    subject: (v) => t("subject", v),
    greeting: t("greeting"),
    ready: (v) => t("ready", v),
    from: (v) => t("from", v),
    to: (v) => t("to", v),
    room: (v) => t("room", v),
    guests: (v) => t("guests", v),
    open: (v) => t("open", v),
    closing: t("closing"),
  };
}

const MAX_TITLE = 120;

/** Collapses line breaks and runs of spaces so a title cannot break the message layout. */
function oneLine(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, MAX_TITLE);
}

function stamp(iso: string): string {
  return `${formatDate(iso)} ${formatClock(iso)}`;
}

/**
 * A mailto: link (no recipient) that opens the person's own email app with a short note and a link
 * to the issued function sheet. Deliberately carries no dietary details, prices or extra answers:
 * email is not a secure channel, so the detail stays behind the sign-in. Dates are DD/MM/YYYY,
 * 24-hour, Europe/London.
 */
export function sheetMailto(input: SheetMailtoInput, text: SheetMailText): string {
  const title = oneLine(input.title);
  const { version } = input;
  const subject = text.subject({ title, date: formatDate(input.startsAt), version });
  const lines = [
    text.greeting,
    "",
    text.ready({ title, version }),
    text.from({ when: stamp(input.startsAt) }),
    text.to({ when: stamp(input.endsAt) }),
    ...(input.room ? [text.room({ room: oneLine(input.room) })] : []),
    text.guests({ guests: input.guests }),
    "",
    text.open({ url: input.url }),
    "",
    text.closing,
  ];
  const body = lines.join("\r\n");
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
