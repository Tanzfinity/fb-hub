import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runJob, type ClaimedJob, type Rpc } from "./run-job.ts";
import type { FetchError, FetchOk } from "./safe-fetch.ts";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

const source = (method: string, feed: string, hosts = ["www.gov.uk"]): ClaimedJob => ({
  kind: "source_check",
  job_id: "00000000-0000-4000-8000-000000000001",
  source: {
    id: "s1",
    key: "fsa",
    authority: "Food Standards Agency",
    method,
    feed_url: feed,
    homepage_url: "https://www.gov.uk/",
    jurisdictions: ["england"],
    categories: ["food_safety"],
  },
  allow_hosts: hosts,
});

type Call = { fn: string; args: Record<string, unknown> };

function deps(
  pages: Record<string, FetchOk | FetchError>,
  answers: Partial<Record<string, (args: Record<string, unknown>) => unknown>> = {},
) {
  const calls: Call[] = [];
  const fetched: string[] = [];
  const opts: { url: string; maxBytes?: number }[] = [];
  const rpc: Rpc = async (fn, args) => {
    calls.push({ fn, args });
    const a = answers[fn];
    return { data: a ? a(args) : null, error: null };
  };
  const fetch = async (url: string, allow: Set<string>, o?: { maxBytes?: number }) => {
    fetched.push(url);
    opts.push({ url, maxBytes: o?.maxBytes });
    if (!allow.has(new URL(url).hostname)) return { error: "blocked_host" } as FetchError;
    return pages[url] ?? ({ error: "http", status: 404 } as FetchError);
  };
  const slept: { url: string; ms: number }[] = [];
  const sleep = async (ms: number) => {
    slept.push({ url: fetched.at(-1) ?? "", ms });
  };
  return {
    deps: { fetch, rpc, now: () => new Date("2026-12-11T12:00:00Z"), sleep },
    calls,
    fetched,
    opts,
    slept,
  };
}

const ok = (body: string, type = "application/atom+xml"): FetchOk => ({ status: 200, type, body });

const atom = (entries: { url: string; title: string; updated: string; summary?: string }[]) =>
  `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>t</title>${entries
    .map(
      (e) =>
        `<entry><id>${e.url}</id><title>${e.title}</title><updated>${e.updated}</updated>${e.summary ? `<summary>${e.summary}</summary>` : ""}<link rel="alternate" type="text/html" href="${e.url}"/></entry>`,
    )
    .join("")}</feed>`;

describe("runJob", () => {
  it("finishes ok with zero entries and no version when a feed answers with HTML", async () => {
    const feed = "https://www.gov.uk/x.atom";
    const d = deps({ [feed]: ok("<html><body>Not a feed</body></html>", "text/html") });
    const out = await runJob(source("atom", feed), d.deps);
    expect(out.outcome).toBe("ok");
    expect(d.calls.map((c) => c.fn)).toEqual(["reg_finish_job"]);
    expect(d.calls[0].args).toMatchObject({ p_outcome: "ok", p_detail: { entries: 0 } });
  });

  it("reports a 403 as http_403", async () => {
    const feed = "https://www.gov.uk/x.atom";
    const d = deps({ [feed]: { error: "http", status: 403 } });
    const out = await runJob(source("atom", feed), d.deps);
    expect(out.outcome).toBe("http_403");
    expect(d.calls.at(-1)).toMatchObject({ fn: "reg_finish_job", args: { p_outcome: "http_403" } });
  });

  it("fetches only entries the database says need it, and records one version", async () => {
    const feed = "https://www.gov.uk/x.atom";
    const known = "https://www.gov.uk/guidance/known";
    const fresh = "https://www.gov.uk/guidance/food-business-registration";
    const d = deps(
      {
        [feed]: ok(
          atom([
            { url: known, title: "Food hygiene: known", updated: "2026-12-01T09:00:00Z" },
            { url: fresh, title: "Register a food business", updated: "2026-12-02T09:00:00Z" },
          ]),
        ),
        "https://www.gov.uk/api/content/guidance/food-business-registration": ok(
          fixture("govuk-content-guide.json"),
          "application/json",
        ),
      },
      {
        reg_record_entries: () => ({
          items: [
            { url: known, item_id: "i-known", is_new: false, needs_fetch: false },
            { url: fresh, item_id: "i-fresh", is_new: true, needs_fetch: true },
          ],
          new_items: 1,
        }),
        reg_record_version: () => "v1",
      },
    );
    const out = await runJob(source("atom", feed), d.deps);
    expect(out.outcome).toBe("ok");
    const versions = d.calls.filter((c) => c.fn === "reg_record_version");
    expect(versions).toHaveLength(1);
    expect(versions[0].args.p_item).toBe("i-fresh");
    const v = versions[0].args.p_version as Record<string, unknown>;
    expect(v.content_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(v.analysis).toEqual({
      doc_type: "guidance",
      categories: ["food_safety"],
      areas: ["fnb", "safety"],
      department_kinds: ["kitchen", "foh", "bar"],
      nations: ["england"],
    });
    expect((versions[0].args.p_sections as unknown[]).length).toBeGreaterThan(1);
    expect(d.fetched).not.toContain("https://www.gov.uk/api/content/guidance/known");
    const entries = d.calls.find((c) => c.fn === "reg_record_entries")!.args.p_entries as {
      url: string;
    }[];
    expect(entries.map((e) => e.url)).toEqual([known, fresh]);
    expect(d.calls.at(-1)).toMatchObject({
      fn: "reg_finish_job",
      args: { p_outcome: "ok", p_detail: { entries: 2, versions: 1 } },
    });
  });

  it("skips and reports entries on a host outside the allow-list", async () => {
    const feed = "https://www.gov.uk/x.atom";
    const d = deps(
      {
        [feed]: ok(
          atom([
            {
              url: "https://www.example.com/a",
              title: "Fire safety elsewhere",
              updated: "2026-12-01T09:00:00Z",
            },
            {
              url: "https://www.hse.gov.uk/news/a",
              title: "Fire safety at HSE",
              updated: "2026-12-01T09:00:00Z",
            },
            {
              url: "https://www.gov.uk/guidance/a",
              title: "Fire safety here",
              updated: "2026-12-01T09:00:00Z",
            },
          ]),
        ),
      },
      {
        reg_record_entries: (args) => ({
          items: (args.p_entries as { url: string }[]).map((e) => ({
            url: e.url,
            item_id: "i",
            is_new: false,
            needs_fetch: false,
          })),
          new_items: 0,
        }),
      },
    );
    await runJob(source("atom", feed), d.deps);
    const entries = d.calls.find((c) => c.fn === "reg_record_entries")!.args.p_entries as {
      url: string;
    }[];
    expect(entries.map((e) => e.url)).toEqual(["https://www.gov.uk/guidance/a"]);
    expect(d.calls.at(-1)!.args.p_detail).toMatchObject({ entries: 1, skipped: 2 });
  });

  it("keeps only hospitality-relevant titles from a legislation feed", async () => {
    const feed = "https://www.legislation.gov.uk/new/uksi/data.feed";
    const tips = "https://www.legislation.gov.uk/uksi/2026/1301";
    const d = deps(
      {
        [feed]: ok(
          atom([
            {
              url: tips,
              title:
                "The Code of Practice (Fair and Transparent Distribution of Tips) Regulations 2026",
              updated: "2026-12-11T09:00:00Z",
            },
            {
              url: "https://www.legislation.gov.uk/uksi/2026/1302",
              title: "The Child Trust Funds (Amendment) (No. 2) Regulations 2026",
              updated: "2026-12-11T09:00:00Z",
            },
          ]),
        ),
      },
      {
        reg_record_entries: (args) => ({
          items: (args.p_entries as { url: string }[]).map((e) => ({
            url: e.url,
            item_id: "i",
            is_new: true,
            needs_fetch: false,
          })),
          new_items: 1,
        }),
      },
    );
    await runJob(source("legislation_feed", feed, ["www.legislation.gov.uk"]), d.deps);
    const entries = d.calls.find((c) => c.fn === "reg_record_entries")!.args.p_entries as {
      url: string;
    }[];
    expect(entries.map((e) => e.url)).toEqual([tips]);
    expect(d.calls.at(-1)!.args.p_detail).toMatchObject({ entries: 1, filtered: 1 });
  });

  it("drops corporate, statistics and off-topic entries from a regulator's atom feed", async () => {
    const feed =
      "https://www.gov.uk/government/organisations/information-commissioner-s-office.atom";
    const keep = "https://www.gov.uk/guidance/data-protection-fining";
    const d = deps(
      {
        [feed]: ok(
          atom([
            {
              url: keep,
              title: "Guidance: Data protection fining",
              updated: "2026-12-11T09:00:00Z",
            },
            {
              url: "https://www.gov.uk/government/publications/ico-annual-report",
              title: "Corporate report: Data protection annual report and accounts",
              updated: "2026-12-11T09:00:00Z",
            },
            {
              url: "https://www.gov.uk/government/news/board-appointments",
              title: "Seven non-executive members appointed to the Board",
              updated: "2026-12-11T09:00:00Z",
            },
          ]),
        ),
      },
      {
        reg_record_entries: (args) => ({
          items: (args.p_entries as { url: string }[]).map((e) => ({
            url: e.url,
            item_id: "i",
            is_new: true,
            needs_fetch: false,
          })),
          new_items: 1,
        }),
      },
    );
    await runJob(source("atom", feed, ["www.gov.uk"]), d.deps);
    const entries = d.calls.find((c) => c.fn === "reg_record_entries")!.args.p_entries as {
      url: string;
    }[];
    expect(entries.map((e) => e.url)).toEqual([keep]);
    expect(d.calls.at(-1)!.args.p_detail).toMatchObject({ entries: 1, filtered: 2 });
  });

  it("keeps a summary-only match for GOV.UK guidance but not for news or cases (live, 11/12/2026)", async () => {
    const feed =
      "https://www.gov.uk/government/organisations/competition-and-markets-authority.atom";
    const keep =
      "https://www.gov.uk/government/publications/fsa-recognition-of-third-party-guidance";
    const d = deps(
      {
        [feed]: ok(
          atom([
            {
              url: keep,
              title: "Policy paper: FSA recognition of third-party guidance",
              summary: "How the FSA recognises industry guidance for food businesses.",
              updated: "2026-12-11T09:00:00Z",
            },
            {
              url: "https://www.gov.uk/cma-cases/meta-whatsapp",
              title: "Suspected abuse of a dominant position by Meta on its WhatsApp platform",
              summary: "The CMA is investigating; consumer messaging and personal data.",
              updated: "2026-12-11T09:00:00Z",
            },
            {
              url: "https://www.gov.uk/government/publications/journalism-report",
              title: "Independent report: Processing of personal data for journalism",
              updated: "2026-12-11T09:00:00Z",
            },
          ]),
        ),
      },
      {
        reg_record_entries: (args) => ({
          items: (args.p_entries as { url: string }[]).map((e) => ({
            url: e.url,
            item_id: "i",
            is_new: true,
            needs_fetch: false,
          })),
          new_items: 1,
        }),
      },
    );
    await runJob(source("atom", feed, ["www.gov.uk"]), d.deps);
    const entries = d.calls.find((c) => c.fn === "reg_record_entries")!.args.p_entries as {
      url: string;
    }[];
    expect(entries.map((e) => e.url)).toEqual([keep]);
    expect(d.calls.at(-1)!.args.p_detail).toMatchObject({ entries: 1, filtered: 2 });
  });

  it("waits five seconds before each legislation.gov.uk document request (its Crawl-delay)", async () => {
    const feed = "https://www.legislation.gov.uk/new/uksi/data.feed";
    const a = "https://www.legislation.gov.uk/uksi/2026/1301";
    const b = "https://www.legislation.gov.uk/uksi/2026/1303";
    const d = deps(
      {
        [feed]: ok(
          atom([
            { url: a, title: "The Tips Regulations 2026", updated: "2026-12-11T09:00:00Z" },
            {
              url: b,
              title: "The Employment Tribunals Regulations 2026",
              updated: "2026-12-11T09:00:00Z",
            },
          ]),
        ),
      },
      {
        reg_record_entries: (args) => ({
          items: (args.p_entries as { url: string }[]).map((e) => ({
            url: e.url,
            item_id: "i",
            is_new: true,
            needs_fetch: true,
          })),
          new_items: 2,
        }),
      },
    );
    await runJob(source("legislation_feed", feed, ["www.legislation.gov.uk"]), d.deps);
    expect(d.slept).toEqual([
      { url: feed, ms: 5000 },
      { url: `${a}/data.xml`, ms: 5000 },
    ]);
  });

  it("reads legislation data XML for a Library document and records its pending changes", async () => {
    const url = "https://www.legislation.gov.uk/ukpga/1990/16/section/8";
    const job: ClaimedJob = {
      kind: "document_fetch",
      job_id: "00000000-0000-4000-8000-000000000002",
      item: {
        id: "i-doc",
        canonical_url: url,
        legislation_uri: url,
        content_hash: null,
        source_updated_at: null,
      },
      allow_hosts: ["www.legislation.gov.uk"],
    };
    const d = deps(
      { [url + "/data.xml"]: ok(fixture("legislation-ukpga-1990-16-s8.xml"), "application/xml") },
      { reg_record_version: () => "v1" },
    );
    const out = await runJob(job, d.deps);
    expect(out.outcome).toBe("ok");
    const v = d.calls.find((c) => c.fn === "reg_record_version")!;
    expect(v.args).toMatchObject({
      p_item: "i-doc",
      p_version: {
        changes_not_applied: true,
        analysis: {
          doc_type: "legislation",
          nations: ["england", "wales", "scotland", "northern_ireland"],
        },
      },
    });
    expect(d.calls.at(-1)).toMatchObject({ fn: "reg_finish_job", args: { p_outcome: "ok" } });
  });

  it("allows legislation.gov.uk documents up to 8 MB (whole Acts run to 2–7 MB, live 12/12/2026)", async () => {
    const url = "https://www.legislation.gov.uk/ukpga/2003/17";
    const job: ClaimedJob = {
      kind: "document_fetch",
      job_id: "00000000-0000-4000-8000-000000000004",
      item: {
        id: "i-act",
        canonical_url: url,
        legislation_uri: null,
        content_hash: null,
        source_updated_at: null,
      },
      allow_hosts: ["www.legislation.gov.uk"],
    };
    const d = deps({});
    await runJob(job, d.deps);
    expect(d.opts).toEqual([{ url: url + "/data.xml", maxBytes: 8 * 1024 * 1024 }]);
  });

  it("keeps the 2 MB default for GOV.UK documents", async () => {
    const url = "https://www.gov.uk/guidance/big";
    const job: ClaimedJob = {
      kind: "document_fetch",
      job_id: "00000000-0000-4000-8000-000000000005",
      item: {
        id: "i-g",
        canonical_url: url,
        legislation_uri: null,
        content_hash: null,
        source_updated_at: null,
      },
      allow_hosts: ["www.gov.uk"],
    };
    const d = deps({});
    await runJob(job, d.deps);
    expect(d.opts).toEqual([
      { url: "https://www.gov.uk/api/content/guidance/big", maxBytes: undefined },
    ]);
  });

  it("does not record a version for a document that yields no text", async () => {
    const url = "https://www.gov.uk/guidance/missing";
    const job: ClaimedJob = {
      kind: "document_fetch",
      job_id: "00000000-0000-4000-8000-000000000003",
      item: {
        id: "i-doc",
        canonical_url: url,
        legislation_uri: null,
        content_hash: null,
        source_updated_at: null,
      },
      allow_hosts: ["www.gov.uk"],
    };
    const d = deps({});
    const out = await runJob(job, d.deps);
    expect(out.outcome).toBe("http_error");
    expect(d.calls.map((c) => c.fn)).toEqual(["reg_finish_job"]);
  });
});
