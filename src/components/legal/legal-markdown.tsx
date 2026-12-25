import Link from "@/components/ui/link";
import { Fragment, type ReactNode } from "react";

/**
 * Renders the legal pages (docs/legal/drafts/*.md) from a small, safe subset of
 * Markdown: headings, paragraphs, bullet and numbered lists (one level of
 * nesting), pipe tables, blockquotes, rules, **bold**, *italic*, `code` and
 * [links](url). Output is React elements — never raw HTML.
 *
 * `{{TOKEN}}` placeholders are replaced through `tokens`. While a value is missing, a table row
 * or list line that only gives that value is left out; inside a sentence the gap is rendered by
 * `missing` (e.g. "to be added before launch"), because legal wording is never changed here.
 */

export type LegalTokens = Record<string, string | null>;

type Ctx = { tokens: LegalTokens; missing: ReactNode };

type ListItem = { text: string; children: { ordered: boolean; items: string[] } | null };

const HEADING = /^(#{1,4})\s+(.*)$/;
const BULLET = /^(\s*)[-*]\s+(.*)$/;
const NUMBERED = /^(\s*)(\d+)[.)]\s+(.*)$/;
const TABLE_RULE = /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

/**
 * A table cell or list line that is nothing but one detail: an optional label, the token and an
 * optional note in brackets, e.g. "**email:** {{EMAIL}} (for all complaints);".
 */
const ONE_DETAIL =
  /^(?:\**(?:email|telephone):\**\s*|Registered with the Information Commission, registration number\s+)?\{\{([A-Z_]+)\}\}(?:\s*\([^)]*\))?[;.]?(?:\s+or)?$/i;

function onlyMissing(text: string, ctx: Ctx): boolean {
  const token = ONE_DETAIL.exec(text)?.[1];
  return token !== undefined && !ctx.tokens[token];
}

export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[*_`[\]()]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function splitRow(line: string): string[] {
  let l = line.trim();
  if (l.startsWith("|")) l = l.slice(1);
  if (l.endsWith("|")) l = l.slice(0, -1);
  return l.split("|").map((c) => c.trim());
}

/** Inline formatting: tokens, links, bold, italic and code. */
export function renderInline(text: string, ctx: Ctx, keyPrefix = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern =
    /\{\{([A-Z_]+)\}\}|\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|\*([^*\s][^*]*)\*/g;
  let last = 0;
  let k = 0;
  for (const m of text.matchAll(pattern)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const key = `${keyPrefix}-${k++}`;
    if (m[1]) {
      const value = ctx.tokens[m[1]];
      out.push(
        value ? (
          <Fragment key={key}>{value}</Fragment>
        ) : (
          <Fragment key={key}>{ctx.missing}</Fragment>
        ),
      );
    } else if (m[2] !== undefined) {
      const href = m[3];
      const label = renderInline(m[2], ctx, key);
      if (href.startsWith("/")) {
        out.push(
          <Link
            key={key}
            href={href}
            className="text-primary font-medium underline-offset-2 hover:underline"
          >
            {label}
          </Link>,
        );
      } else if (/^(https?:|mailto:)/.test(href)) {
        out.push(
          <a
            key={key}
            href={href}
            className="text-primary font-medium underline-offset-2 hover:underline"
            rel="noopener noreferrer"
            target={href.startsWith("http") ? "_blank" : undefined}
          >
            {label}
          </a>,
        );
      } else {
        out.push(<Fragment key={key}>{label}</Fragment>);
      }
    } else if (m[4] !== undefined) {
      out.push(
        <strong key={key} className="font-semibold">
          {renderInline(m[4], ctx, key)}
        </strong>,
      );
    } else if (m[5] !== undefined) {
      out.push(
        <code key={key} className="bg-muted rounded px-1 py-0.5 text-[0.9em]">
          {m[5]}
        </code>,
      );
    } else if (m[6] !== undefined) {
      out.push(<em key={key}>{renderInline(m[6], ctx, key)}</em>);
    }
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function List({
  ordered,
  items,
  ctx,
  k,
}: {
  ordered: boolean;
  items: ListItem[];
  ctx: Ctx;
  k: string;
}) {
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag className={`${ordered ? "list-decimal" : "list-disc"} flex flex-col gap-1.5 pl-6`}>
      {items.map((item, i) => (
        <li key={`${k}-${i}`}>
          {renderInline(item.text, ctx, `${k}-${i}`)}
          {item.children ? (
            <div className="mt-1.5">
              <List
                ordered={item.children.ordered}
                items={item.children.items.map((text) => ({ text, children: null }))}
                ctx={ctx}
                k={`${k}-${i}-c`}
              />
            </div>
          ) : null}
        </li>
      ))}
    </Tag>
  );
}

export function LegalMarkdown({
  source,
  tokens,
  missing,
}: {
  source: string;
  tokens: LegalTokens;
  missing: ReactNode;
}) {
  const ctx: Ctx = { tokens, missing };
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;
  let titled = false;
  const isBlockStart = (l: string) =>
    !l.trim() ||
    HEADING.test(l) ||
    BULLET.test(l) ||
    NUMBERED.test(l) ||
    l.trim().startsWith("|") ||
    l.trim().startsWith(">") ||
    /^-{3,}\s*$/.test(l.trim());

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2].trim();
      const id = slugifyHeading(text);
      const content = renderInline(text, ctx, `h${key}`);
      if (level === 1) {
        // One h1 a page: a template inside a document has its own title, a level down.
        blocks.push(
          titled ? (
            <h2 key={key++} id={id} className="mt-10 text-3xl font-extrabold tracking-tight">
              {content}
            </h2>
          ) : (
            <h1 key={key++} id={id} className="text-3xl font-extrabold tracking-tight">
              {content}
            </h1>
          ),
        );
        titled = true;
      } else if (level === 2)
        blocks.push(
          <h2 key={key++} id={id} className="mt-6 scroll-mt-20 text-xl font-bold">
            {content}
          </h2>,
        );
      else if (level === 3)
        blocks.push(
          <h3 key={key++} id={id} className="mt-4 scroll-mt-20 text-lg font-semibold">
            {content}
          </h3>,
        );
      else
        blocks.push(
          <h4 key={key++} id={id} className="mt-3 scroll-mt-20 font-semibold">
            {content}
          </h4>,
        );
      i += 1;
      continue;
    }

    if (/^-{3,}$/.test(trimmed)) {
      blocks.push(<hr key={key++} className="border-border my-2" />);
      i += 1;
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quote.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      const paras = quote.join("\n").split(/\n\s*\n/);
      blocks.push(
        <blockquote
          key={key++}
          className="border-primary bg-muted/50 flex flex-col gap-2 rounded-r-md border-l-4 px-4 py-3"
        >
          {paras.map((p, n) => (
            <p key={n}>{renderInline(p.replace(/\n/g, " "), ctx, `q${key}-${n}`)}</p>
          ))}
        </blockquote>,
      );
      continue;
    }

    if (trimmed.startsWith("|") && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1].trim())) {
      const head = splitRow(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const row = splitRow(lines[i]);
        if (!row.some((cell) => onlyMissing(cell, ctx))) rows.push(row);
        i += 1;
      }
      const k = key++;
      blocks.push(
        <div
          key={k}
          className="border-border overflow-x-auto rounded-lg border"
          tabIndex={0}
          role="region"
          aria-label={head.join(", ")}
        >
          <table
            className={`w-full border-collapse text-left text-sm ${head.length > 2 ? "min-w-[32rem]" : ""}`}
          >
            <thead className="bg-muted">
              <tr>
                {head.map((h, n) => (
                  <th
                    key={n}
                    scope="col"
                    className="border-border border-b px-3 py-2 font-semibold"
                  >
                    {renderInline(h, ctx, `t${k}-h${n}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, rn) => (
                <tr key={rn} className="border-border border-b last:border-b-0">
                  {r.map((c, cn) => (
                    <td key={cn} className="px-3 py-2 align-top">
                      {renderInline(c, ctx, `t${k}-${rn}-${cn}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    const bullet = BULLET.exec(line);
    const numbered = NUMBERED.exec(line);
    if ((bullet && bullet[1].length === 0) || (numbered && numbered[1].length === 0)) {
      const ordered = Boolean(numbered && !bullet);
      const items: ListItem[] = [];
      while (i < lines.length) {
        const l = lines[i];
        const b = BULLET.exec(l);
        const n = NUMBERED.exec(l);
        const indent = (b?.[1] ?? n?.[1] ?? "").length;
        if ((b || n) && indent === 0) {
          if (ordered !== Boolean(n && !b)) break;
          items.push({ text: (b ? b[2] : n![3]).trim(), children: null });
          i += 1;
        } else if ((b || n) && indent > 0 && items.length) {
          const last = items[items.length - 1];
          if (!last.children) last.children = { ordered: Boolean(n && !b), items: [] };
          last.children.items.push((b ? b[2] : n![3]).trim());
          i += 1;
        } else if (l.trim() && !isBlockStart(l) && items.length) {
          // A wrapped line continues the previous item.
          const last = items[items.length - 1];
          if (last.children) last.children.items[last.children.items.length - 1] += ` ${l.trim()}`;
          else last.text += ` ${l.trim()}`;
          i += 1;
        } else if (
          !l.trim() &&
          i + 1 < lines.length &&
          (BULLET.test(lines[i + 1]) || NUMBERED.test(lines[i + 1]))
        ) {
          i += 1; // a blank line between items of the same list
        } else {
          break;
        }
      }
      const shown = items.filter((item) => !onlyMissing(item.text, ctx));
      blocks.push(<List key={key} ordered={ordered} items={shown} ctx={ctx} k={`l${key++}`} />);
      continue;
    }

    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && (para.length === 0 || !isBlockStart(lines[i]))) {
      para.push(lines[i].trim());
      i += 1;
    }
    blocks.push(<p key={key}>{renderInline(para.join(" "), ctx, `p${key++}`)}</p>);
  }

  return <div className="flex flex-col gap-3 leading-relaxed">{blocks}</div>;
}
