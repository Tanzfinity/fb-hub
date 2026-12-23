/** Putting the booking screen on a business's website: addresses, codes and what is still missing. */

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

/** What to paste into a website. `base` is Taventra's own address, `title` names the frame for screen readers. */
export function embedCodes(base: string, slug: string, title: string) {
  const link = `${base}/book/${slug}`;
  return {
    link,
    script: `<div data-taventra-spa="${slug}"></div>\n<script src="${base}/embed/spa.js" async></script>`,
    frame: `<iframe src="${base}/embed/spa/${slug}" title="${escapeHtml(title)}" allow="clipboard-write" style="width:100%;height:900px;border:0"></iframe>`,
    button: `<a href="${link}" target="_blank" rel="noopener">Book now</a>`,
  };
}

type Item = { name: string; online: boolean; archived_at: string | null; price_pence: number };
export type Blocker =
  | { kind: "department" | "hours" | "shifts" | "items" }
  | { kind: "price" | "package"; name: string };

/** What still stops guests booking online. The same rules as private.spa_online_items and the times. */
export function onlineBlockers(s: {
  department: boolean;
  /** opening-hours rows */
  hours: number;
  /** published shifts from now on for people who give treatments */
  shifts: number;
  treatments: (Item & { id: string; guests: number; needs_therapist: boolean })[];
  packages: (Item & { items: string[] })[];
}): Blocker[] {
  const out: Blocker[] = [];
  if (!s.department) out.push({ kind: "department" });
  if (!s.hours) out.push({ kind: "hours" });
  const byId = new Map(s.treatments.map((t) => [t.id, t]));
  const offered = <T extends Item>(list: T[]) => list.filter((i) => i.online && !i.archived_at);
  const treatments = offered(s.treatments);
  const packages = offered(s.packages);
  for (const i of [...treatments, ...packages]) {
    if (i.price_pence <= 0) out.push({ kind: "price", name: i.name });
  }
  const fits = (p: { items: string[] }) =>
    p.items.length > 0 &&
    p.items.every((id) => byId.get(id)?.guests === 1 && !byId.get(id)?.archived_at);
  for (const p of packages) if (!fits(p)) out.push({ kind: "package", name: p.name });
  const good = [
    ...treatments.filter((t) => t.price_pence > 0).map((t) => [t.id]),
    ...packages.filter((p) => p.price_pence > 0 && fits(p)).map((p) => p.items),
  ];
  if (!good.length) out.push({ kind: "items" });
  // a session without a therapist can be booked with nobody on the rota
  else if (!s.shifts && good.every((ids) => ids.some((id) => byId.get(id)?.needs_therapist))) {
    out.push({ kind: "shifts" });
  }
  return out;
}
