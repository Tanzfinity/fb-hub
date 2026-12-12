// Regulatory Intelligence: one monitor job (spec §7). Pure apart from the dependencies it is given:
// `fetch` (safeFetch or a fake), `rpc` (the service-role database functions of migration 003500)
// and `now`. A source check reads the source's listing with its adapter, records the entries,
// then retrieves only the documents the database says need it; a document fetch re-reads one
// Library item. Every outcome is written back with reg_finish_job.
// Documents: GOV.UK pages through the Content API JSON, legislation.gov.uk through its data XML,
// anything else as the page's plain text. Retrieved content leaves here as plain text only.
import { canonicalUrl, upgradeKnownHttp } from "./canonical.ts";
import { classify, isRelevantEntry, legislationTypeOf, type Nation } from "./classify.ts";
import { parseFeed } from "./parse-feed.ts";
import { govukContentFacts, govukContentSections, parseGovukSearch } from "./parse-govuk.ts";
import { legislationExtent, legislationSections } from "./parse-legislation.ts";
import { pageWatchEntries } from "./parse-page.ts";
import {
  LEGISLATION_MAX_BYTES,
  type FetchError,
  type FetchOk,
  type safeFetch,
} from "./safe-fetch.ts";
import { hashSections, htmlToText, type Entry, type Section } from "./sections.ts";

export type ClaimedSource = {
  id: string;
  key: string;
  authority: string;
  method: string;
  feed_url: string;
  homepage_url: string;
  jurisdictions: string[];
  categories: string[];
};

export type ClaimedItem = {
  id: string;
  canonical_url: string;
  legislation_uri: string | null;
  content_hash: string | null;
  source_updated_at: string | null;
  authority?: string | null;
  title?: string | null;
  jurisdictions?: string[];
  categories?: string[];
};

export type ClaimedJob =
  | { kind: "source_check"; job_id: string; source: ClaimedSource; allow_hosts: string[] }
  | { kind: "document_fetch"; job_id: string; item: ClaimedItem; allow_hosts: string[] };

export type Rpc = (
  fn: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;

export type Deps = {
  fetch: (
    url: string,
    allowHosts: Set<string>,
    opts?: Parameters<typeof safeFetch>[2],
  ) => Promise<FetchOk | FetchError>;
  rpc: Rpc;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
};

export type JobOutcome = {
  outcome: string;
  entries: number;
  versions: number;
  skipped: number;
  /** Feed entries left out as off-topic (no keyword rule matched) or about the regulator itself. */
  filtered: number;
  docErrors: number;
};

/** Entries sent to the database in one check (the function's own limit). */
const MAX_ENTRIES = 200;
/** legislation.gov.uk's robots.txt asks for five seconds between requests (Crawl-delay: 5). */
const CRAWL_DELAYS: Record<string, number> = { "www.legislation.gov.uk": 5000 };
const FILTERED_METHODS = new Set(["atom", "rss", "legislation_feed"]);
/** Documents retrieved in one source check; the rest stay "needs fetch" for the next check. */
const MAX_DOCUMENTS = 15;

type Doc = {
  sections: Section[];
  updatedAt: string | null;
  withdrawn: boolean;
  changesPending: boolean;
  changeKind: string | null;
  note: string | null;
  title: string | null;
  documentType: string | null;
  extent: Nation[] | null;
};

/** What the classifier knows about a document besides its own reply. */
type Context = {
  url: string;
  title: string;
  summary: string | null;
  authority: string;
  categories: string[];
  nations: string[];
};

const isError = <T extends object>(r: T | FetchError): r is FetchError => "error" in r;

/** The outcome codes reg_finish_job understands; 401/403/451 block the source. */
export function outcomeOf(e: FetchError): string {
  if (e.error === "http") {
    if (e.status === 401 || e.status === 403 || e.status === 451) return `http_${e.status}`;
    return "http_error";
  }
  return e.error;
}

class RpcError extends Error {}

async function call(rpc: Rpc, fn: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await rpc(fn, args);
  if (error) throw new RpcError(`${fn}:${error.code ?? "error"}`);
  return data;
}

function entriesFor(source: ClaimedSource, body: string): Entry[] {
  switch (source.method) {
    case "govuk_search_api":
      return parseGovukSearch(body);
    case "atom":
    case "rss":
    case "legislation_feed":
      return parseFeed(body);
    case "page_watch":
      return pageWatchEntries(body, "a", source.feed_url);
    default:
      return [];
  }
}

/** How a document is read: GOV.UK Content API, legislation data XML, or the page itself. */
function documentRequest(url: string): {
  fetchUrl: string;
  kind: "govuk" | "legislation" | "page";
} {
  const u = new URL(url);
  if (u.hostname === "www.gov.uk" && u.pathname.length > 1 && !u.pathname.startsWith("/api/")) {
    return { fetchUrl: `https://www.gov.uk/api/content${u.pathname}`, kind: "govuk" };
  }
  if (u.hostname === "www.legislation.gov.uk") {
    const path = u.pathname.replace(/\/data\.xml$/, "");
    return { fetchUrl: `https://www.legislation.gov.uk${path}/data.xml`, kind: "legislation" };
  }
  return { fetchUrl: url, kind: "page" };
}

async function readDocument(
  url: string,
  allow: Set<string>,
  deps: Deps,
): Promise<Doc | FetchError | null> {
  const req = documentRequest(url);
  const res =
    req.kind === "legislation"
      ? await deps.fetch(req.fetchUrl, allow, { maxBytes: LEGISLATION_MAX_BYTES })
      : await deps.fetch(req.fetchUrl, allow);
  if (isError(res)) return res;
  if (req.kind === "govuk") {
    const facts = govukContentFacts(res.body);
    if (!facts) return null;
    return {
      sections: govukContentSections(res.body),
      updatedAt: facts.updatedAt,
      withdrawn: facts.withdrawn,
      changesPending: false,
      changeKind: null,
      note: facts.latestChangeNote,
      title: facts.title,
      documentType: facts.documentType,
      extent: null,
    };
  }
  if (req.kind === "legislation") {
    const { sections, changesPending } = legislationSections(res.body);
    return {
      sections,
      updatedAt: null,
      withdrawn: false,
      changesPending,
      changeKind: null,
      note: null,
      title: null,
      documentType: null,
      extent: legislationExtent(res.body),
    };
  }
  if (!/html/.test(res.type)) return null;
  const text = htmlToText(res.body).slice(0, 100_000);
  return {
    sections: text ? [{ anchor: "page", heading: null, text }] : [],
    updatedAt: null,
    withdrawn: false,
    changesPending: false,
    changeKind: null,
    note: null,
    title: null,
    documentType: null,
    extent: null,
  };
}

async function recordDocument(
  jobId: string,
  itemId: string,
  doc: Doc,
  ctx: Context,
  deps: Deps,
): Promise<boolean> {
  if (!doc.sections.length && !doc.withdrawn) return false;
  const c = classify({
    title: doc.title ?? ctx.title,
    summary: ctx.summary,
    authority: ctx.authority,
    sourceCategories: ctx.categories,
    sourceNations: ctx.nations,
    govukDocumentType: doc.documentType ?? undefined,
    legislationType: legislationTypeOf(ctx.url),
    extent: doc.extent,
  });
  const version: Record<string, unknown> = {
    content_hash: await hashSections(doc.sections),
    source_updated_at: doc.updatedAt,
    withdrawn: doc.withdrawn,
    changes_not_applied: doc.changesPending,
  };
  if (doc.changeKind) version.change_kind = doc.changeKind;
  if (doc.note) version.changes = { note: doc.note };
  version.analysis = {
    doc_type: c.docType,
    categories: c.categories,
    areas: c.areas,
    department_kinds: c.departmentKinds,
    nations: c.nations,
  };
  await call(deps.rpc, "reg_record_version", {
    p_job: jobId,
    p_item: itemId,
    p_version: version,
    p_sections: doc.sections,
  });
  return true;
}

async function finish(deps: Deps, jobId: string, out: JobOutcome, error?: string) {
  const detail: Record<string, unknown> = {
    entries: out.entries,
    versions: out.versions,
    skipped: out.skipped,
    filtered: out.filtered,
    doc_errors: out.docErrors,
  };
  if (error) detail.error = error;
  await call(deps.rpc, "reg_finish_job", {
    p_job: jobId,
    p_outcome: out.outcome,
    p_detail: detail,
  });
}

async function runSource(job: Extract<ClaimedJob, { kind: "source_check" }>, deps: Deps) {
  const allow = new Set(job.allow_hosts.map((h) => h.toLowerCase()));
  const out: JobOutcome = {
    outcome: "ok",
    entries: 0,
    versions: 0,
    skipped: 0,
    filtered: 0,
    docErrors: 0,
  };
  const res = await deps.fetch(job.source.feed_url, allow);
  if (isError(res)) {
    out.outcome = outcomeOf(res);
    await finish(deps, job.job_id, out, res.status ? `HTTP ${res.status}` : res.error);
    return out;
  }

  const seen = new Set<string>();
  const entries: Record<string, unknown>[] = [];
  const byUrl = new Map<string, Entry>();
  for (const e of entriesFor(job.source, res.body)) {
    const url = canonicalUrl(upgradeKnownHttp(e.url));
    if (!url || !allow.has(new URL(url).hostname)) {
      out.skipped += 1;
      continue;
    }
    if (seen.has(url) || entries.length >= MAX_ENTRIES) continue;
    // Regulator and legislation feeds list everything they publish (traffic orders, pesticides,
    // annual reports, enforcement cases): keep entries a hospitality keyword rule matches
    if (FILTERED_METHODS.has(job.source.method) && !isRelevantEntry(e.title, e.summary)) {
      out.filtered += 1;
      continue;
    }
    seen.add(url);
    byUrl.set(url, e);
    entries.push({
      url,
      title: e.title,
      published_at: e.publishedAt,
      updated_at: e.updatedAt,
      summary: e.summary,
      external_id: e.externalId,
    });
  }
  out.entries = entries.length;
  if (!entries.length) {
    await finish(deps, job.job_id, out);
    return out;
  }

  const recorded = (await call(deps.rpc, "reg_record_entries", {
    p_job: job.job_id,
    p_entries: entries,
  })) as { items?: { url: string; item_id: string; needs_fetch: boolean }[] } | null;
  const due = (recorded?.items ?? []).filter((i) => i.needs_fetch).slice(0, MAX_DOCUMENTS);
  let lastHost = new URL(job.source.feed_url).hostname;
  for (const item of due) {
    const host = new URL(item.url).hostname;
    const delay = CRAWL_DELAYS[host];
    if (delay && host === lastHost) await deps.sleep(delay);
    lastHost = host;
    const doc = await readDocument(item.url, allow, deps);
    if (!doc || isError(doc)) {
      out.docErrors += 1;
      continue;
    }
    const e = byUrl.get(item.url);
    const ctx: Context = {
      url: item.url,
      title: e?.title ?? item.url,
      summary: e?.summary ?? null,
      authority: job.source.authority,
      categories: job.source.categories,
      nations: job.source.jurisdictions,
    };
    if (await recordDocument(job.job_id, item.item_id, doc, ctx, deps)) out.versions += 1;
  }
  await finish(deps, job.job_id, out);
  return out;
}

async function runDocument(job: Extract<ClaimedJob, { kind: "document_fetch" }>, deps: Deps) {
  const allow = new Set(job.allow_hosts.map((h) => h.toLowerCase()));
  const out: JobOutcome = {
    outcome: "ok",
    entries: 0,
    versions: 0,
    skipped: 0,
    filtered: 0,
    docErrors: 0,
  };
  const url = job.item.legislation_uri ?? job.item.canonical_url;
  const doc = await readDocument(url, allow, deps);
  if (doc && isError(doc)) {
    out.outcome = outcomeOf(doc);
    out.docErrors = 1;
    await finish(deps, job.job_id, out, doc.status ? `HTTP ${doc.status}` : doc.error);
    return out;
  }
  const ctx: Context = {
    url,
    title: job.item.title ?? url,
    summary: null,
    authority: job.item.authority ?? "",
    categories: job.item.categories ?? [],
    nations: job.item.jurisdictions ?? [],
  };
  if (doc && (await recordDocument(job.job_id, job.item.id, doc, ctx, deps))) out.versions = 1;
  else {
    out.outcome = "parse_error";
    out.docErrors = 1;
  }
  await finish(deps, job.job_id, out);
  return out;
}

/** Runs a claimed job to the end; a crash is recorded as outcome "error" where the database allows. */
export async function runJob(job: ClaimedJob, deps: Deps): Promise<JobOutcome> {
  try {
    return job.kind === "source_check" ? await runSource(job, deps) : await runDocument(job, deps);
  } catch (e) {
    const out: JobOutcome = {
      outcome: "error",
      entries: 0,
      versions: 0,
      skipped: 0,
      filtered: 0,
      docErrors: 0,
    };
    const reason = e instanceof RpcError ? e.message : "crashed";
    await finish(deps, job.job_id, out, reason).catch(() => undefined);
    return out;
  }
}
