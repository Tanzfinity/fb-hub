// Regulatory Intelligence: official hosts and canonical addresses (spec §8: dedupe by canonical URL).
// Pure: no Deno or Node APIs.

/** Hosts under these suffixes are UK government (GOV.UK, legislation.gov.uk, FSA, HSE, devolved). */
const OFFICIAL_SUFFIXES = [".gov.uk", ".gov.scot", ".gov.wales", ".llyw.cymru"];

/** Regulators the spec names whose sites are not under a government suffix (§8 source list). */
const OFFICIAL_EXACT = new Set([
  "gov.uk",
  "gov.scot",
  "gov.wales",
  "llyw.cymru",
  "ico.org.uk",
  "www.ico.org.uk",
  "acas.org.uk",
  "www.acas.org.uk",
  "equalityhumanrights.com",
  "www.equalityhumanrights.com",
  "sepa.org.uk",
  "www.sepa.org.uk",
  "naturalresources.wales",
  "www.naturalresources.wales",
]);

const TRACKING = /^(utm_[a-z_]*|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|_ga|_gl)$/i;

/** A UK government or named regulator host (lower case, no port, never an IP address). */
export function isOfficialHost(host: string): boolean {
  const h = host.toLowerCase();
  if (!/^[a-z0-9.-]+$/.test(h) || /^[0-9.]+$/.test(h)) return false;
  return OFFICIAL_EXACT.has(h) || OFFICIAL_SUFFIXES.some((s) => h.endsWith(s));
}

/**
 * The one address an official page is known by: https only, lower-case host, default port,
 * no credentials, no fragment, no tracking parameters, other parameters sorted, no trailing
 * slash. Null when invalid or not on an official host.
 */
export function canonicalUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase();
  if (!isOfficialHost(host)) return null;
  const params = [...u.searchParams.entries()]
    .filter(([k]) => !TRACKING.test(k))
    .sort(([a, av], [b, bv]) => (a === b ? av.localeCompare(bv) : a.localeCompare(b)));
  let path = u.pathname.replace(/\/+$/, "");
  if (path === "") path = "";
  const query = params.length ? "?" + new URLSearchParams(params).toString() : "";
  return `https://${host}${path}${query}`;
}

/**
 * legislation.gov.uk's feeds and identifiers use http:// for an https site; upgrade that one host.
 * Any other http address is left alone (and refused by canonicalUrl).
 */
export function upgradeKnownHttp(url: string): string {
  return url.replace(
    /^http:\/\/(www\.)?legislation\.gov\.uk\//i,
    "https://www.legislation.gov.uk/",
  );
}
