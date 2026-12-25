import { formatDate } from "@/core/time";

/** The code goes after the #, which browsers never send: it stays out of addresses servers log. */
export const documentLink = (base: string, token: string) => `${base}/event-document#${token}`;

type Mail = { to: string | null; subject: string; body: string };
/** Opens the manager's own email app. Taventra sends nothing. */
export const mailto = ({ to, subject, body }: Mail) =>
  `mailto:${encodeURIComponent(to ?? "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\r?\n/g, "\r\n"))}`;

/** "20/03/2027" or "20/03/2027 to 21/03/2027", for a subject line. */
export function daysText(startsAt: string, endsAt: string, to: string): string {
  const [a, b] = [formatDate(startsAt), formatDate(endsAt)];
  return a === b ? a : `${a} ${to} ${b}`;
}
