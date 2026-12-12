// Regulatory Intelligence: the only way the monitor reads the web (spec §8, §12).
// https only, exact allow-listed hosts, no IP addresses, no cookies, redirects followed by hand
// and only on the same host, a size cap and a time limit. Pure apart from the fetch it is given.

export type FetchOk = { status: number; type: string; body: string };
export type FetchError = {
  error: "blocked_host" | "too_large" | "timeout" | "redirect_off_host" | "http";
  status?: number;
};

/** The spec's caps: 2 MB and 20 seconds. */
export const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
/** Whole Acts as data XML run to 2–7 MB (live 12/12/2026); only legislation.gov.uk documents get this. */
export const LEGISLATION_MAX_BYTES = 8 * 1024 * 1024;
export const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 5;
/** Generic and identifying (spec §7): names the monitor, carries no account or person. */
export const USER_AGENT = "TaventraHub-RegulatoryMonitor/1.0 (official guidance monitor)";

function allowed(u: URL, allowHosts: Set<string>): boolean {
  const host = u.hostname.toLowerCase();
  if (u.protocol !== "https:" || u.username || u.password || u.port) return false;
  if (/^[0-9.]+$/.test(host) || host.includes(":") || host.startsWith("[")) return false;
  return allowHosts.has(host);
}

async function readCapped(res: Response, maxBytes: number): Promise<string | null> {
  const declared = Number(res.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder("utf-8").decode(all);
}

export async function safeFetch(
  url: string,
  allowHosts: Set<string>,
  opts: { maxBytes?: number; timeoutMs?: number; fetchImpl?: typeof fetch; accept?: string } = {},
): Promise<FetchOk | FetchError> {
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  const doFetch = opts.fetchImpl ?? fetch;
  let current: URL;
  try {
    current = new URL(url);
  } catch {
    return { error: "blocked_host" };
  }
  if (!allowed(current, allowHosts)) return { error: "blocked_host" };
  const startHost = current.hostname.toLowerCase();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await doFetch(current.toString(), {
        method: "GET",
        redirect: "manual",
        credentials: "omit",
        signal: controller.signal,
        headers: {
          "user-agent": USER_AGENT,
          accept:
            opts.accept ??
            "application/json, application/xml, application/atom+xml, text/html;q=0.8, */*;q=0.5",
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        if (!location) return { error: "http", status: res.status };
        const next = new URL(location, current);
        if (next.hostname.toLowerCase() !== startHost || !allowed(next, allowHosts)) {
          return { error: "redirect_off_host", status: res.status };
        }
        current = next;
        continue;
      }
      if (res.status < 200 || res.status >= 300) {
        await res.body?.cancel().catch(() => undefined);
        return { error: "http", status: res.status };
      }
      const body = await readCapped(res, maxBytes);
      if (body === null) return { error: "too_large" };
      return {
        status: res.status,
        type: (res.headers.get("content-type") ?? "").split(";")[0].trim(),
        body,
      };
    }
    return { error: "http", status: 310 };
  } catch (e) {
    if (controller.signal.aborted || (e instanceof DOMException && e.name === "AbortError"))
      return { error: "timeout" };
    return { error: "http" };
  } finally {
    clearTimeout(timer);
  }
}
