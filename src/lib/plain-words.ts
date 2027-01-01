/**
 * Words written with simple marks (rich-text.tsx), as one plain line: for notices sent before the
 * database left the marks out (private.plain_words). Lines become sentences of one line.
 */
export function plainWords(text: string): string {
  const lines = text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) =>
      l
        .replace(/^(#{1,3}|[ \t]*[-*])[ \t]+/, "")
        // The last one may be half open: a notice is cut at 300 characters.
        .replace(/\*\*/g, "")
        .trim(),
    )
    .filter(Boolean);
  return lines.reduce(
    (all, l) => (all ? `${all}${/[.!?:;,]$/.test(all) ? " " : ", "}${l}` : l),
    "",
  );
}
