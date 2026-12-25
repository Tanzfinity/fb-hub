/** The websites that may show a visitor form, and the codes that put it there. */

const HOST =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z][a-z0-9-]*$/;
/** Endings under which people register names, so "hotel.co.uk" is a whole site, not a sub-site. */
const TWO_PART = /\.(?:co|org|ltd|plc|me|net|sch|ac|gov)\.uk$/;

export type Site = { origin: string; pair: string | null };

/** A typed address as scheme and host only, with its www (or bare) partner. Null if it is not one https site. */
export function normaliseSite(input: string): Site | null {
  const typed = input.trim();
  if (!typed) return null;
  let url: URL;
  try {
    url = new URL(
      /^[a-z][a-z0-9+.-]*:/i.test(typed) && !/^[^/]+:\d/.test(typed) ? typed : `https://${typed}`,
    );
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || !HOST.test(url.hostname)) {
    return null;
  }
  const port = url.port ? `:${url.port}` : "";
  const labels = url.hostname.split(".").length;
  const bare = labels === (TWO_PART.test(url.hostname) ? 3 : 2);
  const pair = url.hostname.startsWith("www.")
    ? url.hostname.slice(4)
    : bare
      ? `www.${url.hostname}`
      : null;
  return { origin: url.origin, pair: pair ? `https://${pair}${port}` : null };
}

/** One address a line. `bad` holds the lines that are not a website address. */
export function sitesFromText(text: string, withPairs: boolean) {
  const origins = new Set<string>();
  const bad: string[] = [];
  for (const line of text.split(/[\n,]/).map((l) => l.trim())) {
    if (!line) continue;
    const site = normaliseSite(line);
    if (!site) bad.push(line);
    else {
      origins.add(site.origin);
      if (withPairs && site.pair) origins.add(site.pair);
    }
  }
  return { origins: [...origins], bad };
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Where each form is: its own page, and the name used under /embed/ and in the page's box. */
const FORMS = { spa: "book", events: "enquire" } as const;

/** What to paste into a website. `base` is Taventra's own address, `title` names the frame for screen readers. */
export function embedCodes(
  form: keyof typeof FORMS,
  o: { base: string; slug: string; title: string; button: string },
) {
  const { base, slug } = o;
  const link = `${base}/${FORMS[form]}/${slug}`;
  return {
    link,
    script: `<div data-taventra-${form}="${slug}"></div>\n<script src="${base}/embed/${form}.js" async></script>`,
    frame: `<iframe src="${base}/embed/${form}/${slug}" title="${escapeHtml(o.title)}" allow="clipboard-write" style="width:100%;height:900px;border:0"></iframe>`,
    button: `<a href="${link}" target="_blank" rel="noopener">${escapeHtml(o.button)}</a>`,
  };
}
