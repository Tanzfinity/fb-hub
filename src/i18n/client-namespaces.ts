/**
 * The message sections that code running in the browser reads (through `useTranslations`).
 * Only these are sent to the browser with each page; the rest of the messages file stays
 * on the server. `client-namespaces.test.ts` scans the source and fails if a section used
 * with `useTranslations` is missing here.
 */
export const CLIENT_NAMESPACES = [
  "actions",
  "absence",
  "access",
  "actionCentre",
  "aiCore",
  "allergens",
  "assistant",
  "audits",
  "auth",
  "briefings",
  "businessTypes",
  "checklists",
  "common",
  "demo",
  "errors",
  "events",
  "finance",
  "foodSafety",
  "handovers",
  "help",
  "holiday",
  "hr",
  "incidents",
  "integrationSettings",
  "maintenance",
  "mfa",
  "moreMenu",
  "onboarding",
  "pms",
  "push",
  "requests",
  "rota",
  "settings",
  "spa",
  "spaOnline",
  "eventEnquiry",
  "jobPage",
  "eventDocument",
  "copyText",
  "stock",
  "time",
  "weather",
  "validation",
] as const;

export function pickClientMessages(messages: Record<string, unknown>) {
  return Object.fromEntries(
    CLIENT_NAMESPACES.filter((ns) => ns in messages).map((ns) => [ns, messages[ns]]),
  );
}
