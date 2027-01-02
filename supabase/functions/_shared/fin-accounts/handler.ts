// Taventra Hub · a company's accounting software: signing in, the check, and telling it that the link has ended
// (shared by the fin-accounts Edge Function, its tests and the local app).
//
// A person's wish is asked of the database as that person, so every rule is the database's. Only what a browser must
// never have (the keys) is done as the service role, and only after the database has said yes to the person.
// Nothing that came from outside is logged or sent back: codes of ours, and the database's own words.
import { IntegrationError } from "../../../../src/core/integrations/errors.ts";
import type { Transport } from "../../../../src/core/integrations/types.ts";
import {
  createMockXero,
  type PracticeBooks,
  type PracticeSent,
} from "../../../../src/core/integrations/accounts/mock-xero.ts";
import {
  FIRST_OPTIONS,
  packKeys,
  scopesFor,
  type AccountsProvider,
  type LinkOptions,
} from "../../../../src/core/integrations/accounts/provider.ts";
import { LinkEnded, withKeys } from "../../../../src/core/integrations/accounts/session.ts";
import { readLink, type Claimed } from "./read.ts";
import { sendRound, type Opened, type Photo } from "./send.ts";
import { createXero } from "../../../../src/core/integrations/accounts/xero.ts";

export type Rpc = (
  name: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
export type Deps = {
  /** The person of a valid session, else null. */
  user: (token: string) => Promise<string | null>;
  asUser: (token: string) => Rpc;
  asService: () => Rpc;
  /** Taventra Hub's own id and secret at Xero; null until the owner has saved them. */
  xero: { clientId: string; clientSecret: string } | null;
  /** https://… of the app: the one place a sign-in comes back to. */
  siteUrl: string | null;
  transport: Transport;
  /** A page of a bill, as the service role; null: there is no such file. */
  photo: (path: string) => Promise<Photo | null>;
  sleep?: (ms: number) => Promise<void>;
  /** Goes on with this after the answer. Without it the answer waits. */
  later?: (work: Promise<unknown>) => void;
  /** Codes only. */
  log: (fields: Record<string, string>) => void;
};

export const RETURN_PATH = "/api/finance/accounts/return";
const PRACTICE_PATH = (slug: string) => `/app/${slug}/finance/setup/accounts/practice`;
const MOST_BYTES = 10_000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const STATE = /^[0-9a-f]{64}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

/** The database said no, in words written for the person. */
class Refused extends Error {}
class NotSetUp extends Error {}

async function ask<T>(rpc: Rpc, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await rpc(name, args);
  if (!error) return data as T;
  if (error.code === "22023" || error.code === "42501" || error.code === "P0001")
    throw new Refused(error.message);
  throw new IntegrationError("fault", name);
}

type FinLinks = {
  provider: string;
  companies: { id: string; link: (LinkOptions & { id: string; provider: string }) | null }[];
};

export async function handleAccounts(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== "POST") return reply(405, { error: "method" });
  const body = await readBody(req);
  if (body?.action === "nightly") return night(body, deps);
  if (body?.action === "sending") return sending(body, deps);
  const token = /^Bearer (\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  const user = token ? await deps.user(token) : null;
  if (!token || !user) return reply(401, { error: "unauthorised" });
  if (!body) return reply(400, { error: "bad_request" });
  const action = typeof body.action === "string" ? body.action : "";
  const work = Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : undefined;
  if (!work) return reply(400, { error: "bad_request" });
  const say = (outcome: string) => deps.log({ fn: "fin-accounts", action, outcome });
  try {
    const answer = await work(body, {
      user,
      mine: deps.asUser(token),
      ours: deps.asService(),
      deps,
    });
    say(typeof answer.error === "string" ? answer.error : "ok");
    return reply(200, answer);
  } catch (e) {
    if (e instanceof BadRequest) return reply(400, { error: "bad_request" });
    if (e instanceof Refused) {
      say("refused");
      return reply(200, { error: "refused", message: e.message });
    }
    const error = problemOf(e);
    say(e instanceof IntegrationError ? `${error}: ${e.code} ${e.detail ?? ""}`.trim() : error);
    return reply(200, { error });
  }
}

/** Null: not ours. It is read before anybody is known, so never more than a little of it. */
async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  if (!req.body) return null;
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (let size = 0; ;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MOST_BYTES) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    const parsed = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * The night, called by the database with the id of a job and nothing secret. Anybody may try: the database gives the work
 * for an id once and for minutes only, so a wrong, used or old one does nothing. The answer never says how it went.
 */
async function night(body: Record<string, unknown>, deps: Deps): Promise<Response> {
  if (typeof body.job !== "string" || !UUID.test(body.job))
    return reply(400, { error: "bad_request" });
  const ours = deps.asService();
  const say = (why: string) => deps.log({ fn: "fin-accounts", action: "nightly", outcome: why });
  const worker = crypto.randomUUID();
  let claimed: Claimed | null;
  try {
    claimed = await ask<Claimed | null>(ours, "fin_link_claim", {
      p_worker: worker,
      p_link: null,
      p_job: body.job,
    });
  } catch {
    say("claim_failed");
    return reply(200, { skipped: true });
  }
  if (!claimed) return reply(200, { skipped: true });
  return goOn(
    readClaimed(claimed, worker, Date.now() + NIGHT_MS, 30, { ours, deps }).then(
      (problem) => say(problem ?? "ok"),
      () => say("failed"),
    ),
    deps,
  );
}

async function goOn(work: Promise<unknown>, deps: Deps): Promise<Response> {
  if (deps.later) {
    deps.later(work);
    return reply(202, { accepted: true });
  }
  await work;
  return reply(200, { done: true });
}

/** Every few minutes, for a company with something to send: called as the night is, by the id of a job. */
async function sending(body: Record<string, unknown>, deps: Deps): Promise<Response> {
  if (typeof body.job !== "string" || !UUID.test(body.job))
    return reply(400, { error: "bad_request" });
  const ours = deps.asService();
  const say = (why: string) => deps.log({ fn: "fin-accounts", action: "sending", outcome: why });
  const worker = crypto.randomUUID();
  let opened: Opened | null;
  try {
    opened = await ask<Opened | null>(ours, "fin_send_open", {
      p_worker: worker,
      p_link: null,
      p_job: body.job,
    });
  } catch {
    say("claim_failed");
    return reply(200, { skipped: true });
  }
  if (!opened) return reply(200, { skipped: true });
  return goOn(
    sendOpened(opened, worker, null, Date.now() + NIGHT_MS, 30, { ours, deps }).then(
      (problem) => say(problem ?? "ok"),
      () => say("failed"),
    ),
    deps,
  );
}

/** null: done to the end. Else why not. The company is given back in any case. */
async function sendOpened(
  opened: Opened,
  worker: string,
  bills: string[] | null,
  until: number,
  mostWait: number,
  { ours, deps }: { ours: Rpc; deps: Deps },
): Promise<string | null> {
  let problem: string | null;
  try {
    problem = await sendRound(opened, worker, bills, until, {
      provider: providerFor(
        opened.provider,
        deps,
        opened.slug,
        mostWait,
        practiceOf(opened.link, ours),
      ),
      store: storeOf(opened.link, ours),
      ask: (name, args) => ask(ours, name, args),
      photo: deps.photo,
      billUrl: (bill) =>
        deps.siteUrl && SLUG.test(opened.slug)
          ? new URL(`/app/${opened.slug}/finance/costs/${bill}`, deps.siteUrl).href
          : null,
      sleep: deps.sleep,
    });
  } catch (e) {
    problem = e instanceof NotSetUp ? "not_set_up" : "failed";
    deps.log({
      fn: "fin-accounts",
      action: "sending",
      why: e instanceof IntegrationError ? `${e.code} ${e.detail ?? ""}`.trim() : problem,
    });
  }
  await ask(ours, "fin_send_close_round", {
    p_link: opened.link,
    p_worker: worker,
    p_problem: problem,
  });
  return problem;
}

/** The practice keeps nothing: the database says what was sent to it, and what is in the books of an example business. */
const practiceOf = (link: string, ours: Rpc): Practice => ({
  sent: () => ask<PracticeSent[]>(ours, "fin_link_practice_sent", { p_link: link }),
  books: () => ask<PracticeBooks | null>(ours, "fin_link_practice_books", { p_link: link }),
});
type Practice = {
  sent: () => Promise<PracticeSent[]>;
  books: () => Promise<PracticeBooks | null>;
};

/** One word for the screen; what exactly went wrong stays in our log, without data. */
function problemOf(e: unknown): string {
  if (e instanceof NotSetUp) return "not_set_up";
  if (e instanceof LinkEnded) return e.why;
  if (e instanceof IntegrationError) {
    if (e.code === "config") return "not_set_up";
    if (e.code === "rate_limited") return "busy";
    if (e.code === "auth") return "over";
  }
  return "failed";
}

class BadRequest extends Error {}
function field(body: Record<string, unknown>, name: string, shape: RegExp): string {
  const v = body[name];
  if (typeof v !== "string" || !shape.test(v)) throw new BadRequest(name);
  return v;
}

type Context = { user: string; mine: Rpc; ours: Rpc; deps: Deps };

function providerFor(
  key: string,
  deps: Deps,
  slug = "-",
  mostWait = 5,
  practice?: Practice,
): AccountsProvider {
  if (key === "mock_xero")
    return createMockXero(PRACTICE_PATH(slug), practice?.sent, practice?.books);
  if (key !== "xero" || !deps.xero || !deps.siteUrl) throw new NotSetUp();
  return createXero({
    ...deps.xero,
    returnUrl: new URL(RETURN_PATH, deps.siteUrl).href,
    transport: deps.transport,
    sleep: deps.sleep,
    // 5: somebody is waiting for the page
    mostWait,
  });
}

type Action = (body: Record<string, unknown>, c: Context) => Promise<Record<string, unknown>>;
const ACTIONS: Record<string, Action> = {
  /** The address of the sign-in page, for one company. */
  async start(body, { mine, deps }) {
    const org = field(body, "org", UUID);
    const company = field(body, "company", UUID);
    const slug = field(body, "slug", SLUG);
    const links = await ask<FinLinks>(mine, "fin_links", { p_org: org });
    const now = links.companies.find((c) => c.id === company)?.link;
    // before the start is made: nothing is begun that can't be finished
    const provider = providerFor(links.provider, deps, slug);
    const state = await ask<string>(mine, "fin_link_start", {
      p_org: org,
      p_company: company,
      p_provider: links.provider,
    });
    return { url: provider.signInUrl(state, scopesFor(now ?? FIRST_OPTIONS)) };
  },

  /** Back from the sign-in page, with a code or without. */
  async return(body, { user, ours, deps }) {
    const state = field(body, "state", STATE);
    const begun = await ask<{
      slug: string;
      why?: string;
      start: string;
      provider: string;
      options: LinkOptions | null;
    } | null>(ours, "fin_link_exchange", { p_state: state, p_user: user });
    if (!begun) return { error: "unknown" };
    const { slug } = begun;
    if (begun.why) return { slug, error: begun.why };
    if (body.cancelled === true) return { slug, error: "cancelled" };
    if (typeof body.code !== "string" || body.code === "" || body.code.length > 2000)
      return { slug, error: "failed" };
    try {
      const provider = providerFor(begun.provider, deps, slug);
      const keys = await provider.exchange(body.code);
      const found = await provider.organisations(keys);
      if (found.length === 0) return { slug, error: "none" };
      const practice = provider.key === "mock_xero";
      const kept = await ask<boolean>(ours, "fin_link_keep_start", {
        p_start: begun.start,
        p_key: practice ? null : packKeys(keys),
        p_key_expires_at: practice ? null : keys.expiresAt,
        p_scopes: scopesFor(begun.options ?? FIRST_OPTIONS),
        p_found: found.map(({ id, name, currency }) => ({ id, name, currency })),
      });
      return kept ? { slug, start: begun.start } : { slug, error: "over" };
    } catch (e) {
      if (e instanceof IntegrationError)
        deps.log({
          fn: "fin-accounts",
          action: "return",
          why: `${e.code} ${e.detail ?? ""}`.trim(),
        });
      return { slug, error: problemOf(e) };
    }
  },

  /** "Check now": the day's allowance first, then one look at the organisation. */
  async check(body, { mine, ours, deps }) {
    const org = field(body, "org", UUID);
    const link = field(body, "link", UUID);
    const left = await ask<number>(mine, "fin_link_check", { p_org: org, p_link: link });
    try {
      const provider = await providerOf(link, { mine, ours, org, deps });
      const store = storeOf(link, ours);
      const gone = await withKeys(
        provider,
        store,
        async (keys, external) => {
          const there = await provider.organisation(keys, external);
          if (!there) return provider.key === "mock_xero" ? null : packKeys(keys);
          await ask(ours, "fin_link_checked", { p_link: link, p_name: there.name });
          return false;
        },
        deps.sleep,
      );
      if (gone === false) return { left };
      await store.lost(gone);
      return { left, error: "sign_in_again" };
    } catch (e) {
      if (e instanceof Refused) throw e;
      return { left, error: problemOf(e) };
    }
  },

  /**
   * The link is about to end: the other side is told, if it can be. told: false means that the person removes
   * Taventra Hub there. The app ends the link whatever this answers.
   */
  async tell_ended(body, { mine, ours, deps }) {
    const org = field(body, "org", UUID);
    const link = field(body, "link", UUID);
    const live = await ask<boolean>(mine, "fin_link_may_end", { p_org: org, p_link: link });
    if (!live) return { told: true };
    try {
      const provider = await providerOf(link, { mine, ours, org, deps });
      await withKeys(
        provider,
        storeOf(link, ours),
        (keys, external) => provider.disconnect(keys, external),
        deps.sleep,
      );
      return { told: true };
    } catch {
      return { told: false };
    }
  },

  /** What the organisation can be split by, for the person who chooses it. */
  async splits(body, { mine, ours, deps }) {
    const org = field(body, "org", UUID);
    const link = field(body, "link", UUID);
    // one of the day's looks: it asks the same right and the same switches
    await ask<number>(mine, "fin_link_check", { p_org: org, p_link: link });
    const provider = await providerOf(link, { mine, ours, org, deps });
    const splits = await withKeys(
      provider,
      storeOf(link, ours),
      (keys, external) => provider.splits(keys, external),
      deps.sleep,
    );
    return { splits };
  },

  /** "Read now": the database counts it first. Says nothing about what was read, since not everybody may know. */
  async read(body, { mine, ours, deps }) {
    const org = field(body, "org", UUID);
    const link = field(body, "link", UUID);
    await ask(mine, "fin_link_read_now", { p_org: org, p_link: link });
    const worker = crypto.randomUUID();
    const claimed = await ask<Claimed | null>(ours, "fin_link_claim", {
      p_worker: worker,
      p_link: link,
      p_job: null,
    });
    if (!claimed) return { error: "reading" };
    const until = Date.now() + PERSON_MS;
    const problem = await readClaimed(claimed, worker, until, 5, { ours, deps });
    return problem ? { error: problem } : { read: true };
  },

  /** "Send to Xero" and the answers to a question: these bills now, since somebody waits. What is left goes with the next round. */
  async send(body, { mine, ours, deps }) {
    const org = field(body, "org", UUID);
    const bills = body.bills;
    if (
      !Array.isArray(bills) ||
      bills.length === 0 ||
      bills.length > 50 ||
      !bills.every((b) => typeof b === "string" && UUID.test(b))
    )
      throw new BadRequest("bills");
    const links = await ask<{ link: string }[]>(mine, "fin_send_now", {
      p_org: org,
      p_bills: bills,
    });
    const until = Date.now() + PERSON_MS;
    let error: string | null = null;
    for (const { link } of links) {
      const worker = crypto.randomUUID();
      const opened = await ask<Opened | null>(ours, "fin_send_open", {
        p_worker: worker,
        p_link: link,
        p_job: null,
      });
      // somebody else is sending for this company: these go with them
      if (!opened) error ??= "busy";
      else error = (await sendOpened(opened, worker, bills, until, 5, { ours, deps })) ?? error;
    }
    return error ? { error } : { sent: true };
  },
};

/** Shorter than the time a function may take, so that it can still say how far it came. */
const NIGHT_MS = 100_000;
const PERSON_MS = 60_000;

/** null: read to the end. Else why not. The company is given back in any case. */
async function readClaimed(
  claimed: Claimed,
  worker: string,
  until: number,
  mostWait: number,
  { ours, deps }: { ours: Rpc; deps: Deps },
): Promise<string | null> {
  let problem: string | null;
  try {
    problem = await readLink(claimed, until, {
      provider: providerFor(claimed.provider, deps, "-", mostWait, practiceOf(claimed.link, ours)),
      store: storeOf(claimed.link, ours),
      checked: (name) => ask(ours, "fin_link_checked", { p_link: claimed.link, p_name: name }),
      save: (month, rows, own, unreadable) =>
        ask<string>(ours, "fin_link_save_read", {
          p_link: claimed.link,
          p_worker: worker,
          p_month: `${month}-01`,
          p_rows: rows,
          p_own_pence: own,
          p_problem: unreadable ? "unreadable" : null,
        }),
      saveBank: (rows, why) =>
        ask<string>(ours, "fin_link_save_bank", {
          p_link: claimed.link,
          p_worker: worker,
          p_day: claimed.bank_day,
          p_accounts: rows,
          p_problem: why,
        }),
      saveBills: (rows, skipped, why) =>
        ask<string>(ours, "fin_link_save_bills", {
          p_link: claimed.link,
          p_worker: worker,
          p_bills: rows,
          p_skipped: skipped,
          p_problem: why,
        }),
      saveSent: (rows, askedAt, why) =>
        ask<string>(ours, "fin_link_save_sent", {
          p_link: claimed.link,
          p_worker: worker,
          p_rows: rows,
          p_asked_at: askedAt,
          p_problem: why,
        }),
      sleep: deps.sleep,
    });
  } catch (e) {
    const why = problemOf(e);
    problem = ["not_set_up", "busy", "sign_in_again"].includes(why) ? why : "failed";
    // a code and the part that failed, as for a person's calls
    deps.log({
      fn: "fin-accounts",
      action: "reading",
      why: e instanceof IntegrationError ? `${e.code} ${e.detail ?? ""}`.trim() : why,
    });
  }
  await ask(ours, "fin_link_read_done", {
    p_link: claimed.link,
    p_worker: worker,
    p_problem: problem,
  });
  return problem;
}

async function providerOf(
  link: string,
  { mine, ours, org, deps }: { mine: Rpc; ours: Rpc; org: string; deps: Deps },
) {
  const links = await ask<FinLinks>(mine, "fin_links", { p_org: org });
  const key = links.companies.find((c) => c.link?.id === link)?.link?.provider;
  return providerFor(key ?? "", deps, "-", 5, practiceOf(link, ours));
}

function storeOf(link: string, ours: Rpc) {
  const worker = crypto.randomUUID();
  return {
    take: async (rejected: boolean) => {
      const rows = await ask<
        {
          state: "ready" | "renew" | "wait" | "off" | "sign_in_again";
          key: string | null;
          external_id: string;
        }[]
      >(ours, "fin_link_take_key", { p_link: link, p_worker: worker, p_rejected: rejected });
      return rows[0] ?? null;
    },
    keep: (key: string, expiresAt: string) =>
      ask<boolean>(ours, "fin_link_keep_key", {
        p_link: link,
        p_worker: worker,
        p_key: key,
        p_expires_at: expiresAt,
      }),
    lost: async (key: string | null) => {
      await ask(ours, "fin_link_lost", { p_link: link, p_key: key });
    },
  };
}
