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

const CLOSING = "Attach the PDF from Taventra Hub if needed.";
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
export function sheetMailto(input: SheetMailtoInput): string {
  const title = oneLine(input.title);
  const subject = `Function sheet: ${title}, ${formatDate(input.startsAt)}, version ${input.version}`;
  const lines = [
    "Hello,",
    "",
    `The function sheet for ${title} is ready (version ${input.version}).`,
    `From: ${stamp(input.startsAt)}`,
    `To: ${stamp(input.endsAt)}`,
    ...(input.room ? [`Room: ${oneLine(input.room)}`] : []),
    `Guests: ${input.guests}`,
    "",
    `Open it here (sign in required): ${input.url}`,
    "",
    CLOSING,
  ];
  const body = lines.join("\r\n");
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
