import { Fragment } from "react";

/**
 * Renders procedure text written in a tiny, safe subset of Markdown:
 *   # Heading, ## Subheading, "- " bullets, "1. " numbered steps, **bold**,
 *   blank lines between paragraphs. Output is React text — never raw HTML.
 */
export function RichText({ text }: { text: string }) {
  const blocks: React.ReactNode[] = [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const cls =
        level === 1
          ? "text-2xl font-extrabold"
          : level === 2
            ? "text-xl font-bold"
            : "text-lg font-semibold";
      blocks.push(
        level === 1 ? (
          <h2 key={key++} className={`${cls} mt-6 first:mt-0`}>
            {inline(heading[2])}
          </h2>
        ) : (
          <h3 key={key++} className={`${cls} mt-5 first:mt-0`}>
            {inline(heading[2])}
          </h3>
        ),
      );
      i += 1;
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul key={key++} className="ml-5 list-disc space-y-1">
          {items.map((it, n) => (
            <li key={n}>{inline(it)}</li>
          ))}
        </ul>,
      );
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ol key={key++} className="ml-5 list-decimal space-y-1">
          {items.map((it, n) => (
            <li key={n}>{inline(it)}</li>
          ))}
        </ol>,
      );
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,3}\s|\s*[-*]\s|\s*\d+[.)]\s)/.test(lines[i])
    ) {
      para.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={key++}>
        {para.map((p, n) => (
          <Fragment key={n}>
            {n > 0 ? <br /> : null}
            {inline(p)}
          </Fragment>
        ))}
      </p>,
    );
  }

  return <div className="flex flex-col gap-3 leading-relaxed">{blocks}</div>;
}

function inline(text: string): React.ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, n) =>
      part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
        <strong key={n}>{part.slice(2, -2)}</strong>
      ) : (
        <Fragment key={n}>{part}</Fragment>
      ),
    );
}
