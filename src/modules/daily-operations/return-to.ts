/**
 * Where to go after completing a checklist run when the page that embeds the runner (a room's
 * cleaning checklist) asks to come back to itself. Only a plain path inside this workspace is
 * accepted: no other workspace, scheme, host, dots, query, fragment or backslash.
 * Returns null when the value is not acceptable.
 */
export function safeReturnTo(value: string, base: string): string | null {
  return value.startsWith(`${base}/`) && /^\/app\/[a-z0-9-]+(\/[A-Za-z0-9-]+)+$/.test(value)
    ? value
    : null;
}
