/**
 * Test helpers for pages whose forms moved (behind a tab, a row or a button): what each form
 * sends, so a move cannot drop or rename a field.
 */
const attr = (tag: string, name: string) =>
  tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? undefined;

/** One line per form: its field names in page order, hidden ones and buttons with their value. */
export function forms(html: string): string[] {
  return [...html.matchAll(/<form\b[\s\S]*?<\/form>/g)].map(([form]) => {
    const seen: string[] = [];
    for (const [tag] of form.matchAll(/<(?:input|select|textarea|button)\b[^>]*>/g)) {
      const name = attr(tag, "name");
      if (!name || name.startsWith("$ACTION")) continue;
      const fixed = attr(tag, "type") === "hidden" || tag.startsWith("<button");
      const entry =
        fixed && name !== "clientId" && name !== "requestId"
          ? `${name}=${attr(tag, "value") ?? ""}`
          : name;
      if (!seen.includes(entry)) seen.push(entry);
    }
    return seen.join(" ");
  });
}

/** Every address linked from the page, once, without the ones that only change the view. */
export function links(html: string): string[] {
  const all = [...html.matchAll(/<a\b[^>]*\shref="([^"]*)"/g)].map((m) => m[1]);
  return [...new Set(all)].filter((h) => !/[?&;](tab|new)=/.test(h)).sort();
}

/** The words of the page, for checking that a sentence is still there. */
export const words = (html: string) =>
  html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&#x27;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ")
    .trim();

/** Several views of a page (its tabs and opened forms) taken together. */
export const across = (views: string[], read: (html: string) => string[]) =>
  [...new Set(views.flatMap(read))].sort();
