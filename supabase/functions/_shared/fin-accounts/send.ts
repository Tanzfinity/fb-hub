// Sending the bills of one company as drafts. The database says what comes next and keeps what became of it (fin_send_next,
// fin_send_done); what a draft is made of is in src/core/integrations/accounts/send.ts. This asks in the right order:
// look → ask the database once more → one call → tell the database. Nothing here is logged but codes.
import { IntegrationError } from "../../../../src/core/integrations/errors.ts";
import {
  Unanswered,
  type AccountsProvider,
} from "../../../../src/core/integrations/accounts/provider.ts";
import {
  prepare,
  sameBill,
  type Named,
  type Prepared,
  type SendBill,
  type SendFacts,
  type There,
} from "../../../../src/core/integrations/accounts/send.ts";
import {
  LinkEnded,
  withKeys,
  type KeyStore,
} from "../../../../src/core/integrations/accounts/session.ts";

/** public.fin_send_open() */
export type Opened = { link: string; provider: string; slug: string };
type Which = { send: string; external_id: string; credit: boolean };
/** public.fin_send_next(). Amounts are pence as text. */
export type SendTask =
  | ({ kind: "remove"; print: string } & Which)
  | ({ kind: "photo"; path: string; n: number } & Which)
  | {
      kind: "send" | "look";
      send: string;
      bill: string;
      mark: string;
      credit: boolean;
      capital: boolean;
      supplier: string;
      number: string | null;
      bill_date: string;
      due_date: string | null;
      net: string;
      vat: string;
      /** An earlier try that was never answered, when the bill says something else since. */
      also: { number: string | null; bill_date: string } | null;
      known_supplier: { id: string | null } | null;
      accounts: { sure: string[]; maybe: string[] };
      account: string | null;
      split: string | null;
      whole: boolean;
      options: Named[];
      option: string | null;
      mixed_vat: boolean;
      not_same: string[];
      no_vat: Record<string, string>;
    };
type Look = Extract<SendTask, { kind: "send" | "look" }>;

/** Xero allows 1,000 calls a day for an organisation. These stay for the reading at night. */
const KEPT_CALLS = 150;
const MOST_PHOTO = 10 * 1024 * 1024;
const PHOTO_KINDS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "application/pdf": "pdf",
};
export type Photo = { type: string; bytes: Uint8Array };
/** Whether a file is what it says it is, by how it begins: the store looks only at the type that the sender gave. */
function isKind({ type, bytes }: Photo): boolean {
  const begins = (...start: number[]) => start.every((x, i) => bytes[i] === x);
  if (type === "image/jpeg") return begins(0xff, 0xd8, 0xff);
  if (type === "image/png") return begins(0x89, 0x50, 0x4e, 0x47);
  // readers look for it in the first 1,024 bytes
  return new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-");
}

export type SendDeps = {
  provider: AccountsProvider;
  store: KeyStore;
  /** A function of the database, as the service role. */
  ask: <T>(name: string, args: Record<string, unknown>) => Promise<T>;
  /** null: there is no such file. */
  photo: (path: string) => Promise<Photo | null>;
  /** The page of a bill in Taventra Hub; null: no address of its own (a local app). */
  billUrl: (bill: string) => string | null;
  sleep?: (ms: number) => Promise<void>;
};

/** As the database keeps it: pence as text. */
export const toThere = (t: There) => ({
  id: t.id,
  credit: t.credit,
  status: t.status,
  contact: t.contact,
  supplier: t.supplier,
  number: t.number,
  bill_date: t.billDate,
  due_date: t.dueDate,
  total: t.total.toString(),
  vat: t.vat.toString(),
  owed: t.owed.toString(),
  paid: t.paid.toString(),
  credited: t.credited.toString(),
  currency: t.currency,
  accounts: t.accounts,
  print: t.print,
  text: t.text,
  payments: t.payments.map((p) => ({ id: p.id, on: p.on, pence: p.pence.toString() })),
});

/** Why a round can't go on; null: this bill only. */
function endsRound(e: unknown): string | null {
  if (e instanceof LinkEnded) return e.why === "off" ? "stopped" : "sign_in_again";
  if (!(e instanceof IntegrationError)) return "failed";
  if (e.code === "rate_limited") return "busy";
  if (e.code === "config") return "permission";
  if (e.code === "validation") return null;
  return "failed";
}

const billOf = (t: Look, url: string | null): SendBill => ({
  mark: t.mark,
  credit: t.credit,
  capital: t.capital,
  supplier: t.supplier,
  contact: t.known_supplier ? t.known_supplier.id : undefined,
  number: t.number,
  billDate: t.bill_date,
  dueDate: t.due_date,
  net: BigInt(t.net),
  vat: BigInt(t.vat),
  url,
  accounts: t.accounts,
  account: t.account,
  split: t.split,
  options: t.options,
  option: t.option,
  whole: t.whole,
  mixedVat: t.mixed_vat,
  noVat: t.no_vat,
  notSame: t.not_same,
});

/** null: everything that could be done is done. Else why it stopped; what is left waits for the next round. */
export async function sendRound(
  { link }: Opened,
  worker: string,
  bills: string[] | null,
  until: number,
  { provider, store, ask, photo, billUrl, sleep }: SendDeps,
): Promise<string | null> {
  const keyed = <T>(work: Parameters<typeof withKeys<T>>[2]) =>
    withKeys(provider, store, work, sleep);
  const wait = sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));

  /** What became of a bill must reach the database. If it can't, started_at is still set there, so it is only looked for. */
  async function done(send: string, result: Record<string, unknown>) {
    for (let tries = 1; ; tries++) {
      try {
        return await ask<string>("fin_send_done", {
          p_send: send,
          p_worker: worker,
          p_result: result,
        });
      } catch (e) {
        if (tries === 3) throw e;
        await wait(500 * tries);
      }
    }
  }

  let facts: SendFacts;
  try {
    facts = await keyed((k, org) => provider.sendFacts(k, org));
  } catch (e) {
    const why = endsRound(e) ?? "failed";
    return why === "busy" && provider.callsLeft?.() === 0 ? "day" : why;
  }
  await ask("fin_send_facts", {
    p_link: link,
    p_worker: worker,
    p_short_code: facts.shortCode,
    p_rounding: facts.rounding,
  });

  async function look(t: Look): Promise<There[]> {
    const places = [{ number: t.number, billDate: t.bill_date }];
    if (t.also) places.push({ number: t.also.number, billDate: t.also.bill_date });
    const found: There[] = [];
    for (const place of places)
      found.push(
        ...(await keyed((k, org) => provider.near(k, org, { credit: t.credit, ...place }))),
      );
    return [...new Map(found.map((f) => [f.id, f])).values()];
  }

  async function bill(t: Look): Promise<string | null> {
    const ours = (f: There) => f.text.some((line) => line.includes(t.mark));
    let what: Prepared;
    try {
      const b = billOf(t, billUrl(t.bill));
      const found = await look(t);
      if (t.kind === "look") {
        // nothing is sent: only our own mark is an answer
        const mine = sameBill({ ...b, notSame: [] }, found.filter(ours));
        if ("none" in mine) {
          await done(t.send, { outcome: "not_there" });
          return null;
        }
        what = mine;
      } else {
        const names =
          b.contact === undefined
            ? await keyed((k, org) => provider.suppliers(k, org, b.supplier))
            : [];
        what = prepare(b, facts, names, found);
      }
    } catch (e) {
      // the looking did not work: nothing was sent by this try
      await done(t.send, { outcome: "later" });
      return endsRound(e);
    }
    if ("same" in what) {
      await done(t.send, { outcome: "same", mine: ours(what.same), there: toThere(what.same) });
      return null;
    }
    if ("ask" in what) {
      await done(t.send, { outcome: "ask", candidates: what.ask.map(toThere) });
      return null;
    }
    if ("stop" in what) {
      await done(t.send, { outcome: "stop", reason: what.stop, detail: what.detail ?? {} });
      return null;
    }

    const { draft } = what;
    const key = await ask<string | null>("fin_send_start", { p_send: t.send, p_worker: worker });
    // a switch, the approval or the bill itself changed: the database has it back
    if (key === null) return null;
    let called = false;
    let made: There;
    try {
      made = await keyed((k, org) => {
        called = true;
        return provider.sendDraft(k, org, draft, key);
      });
    } catch (e) {
      if (
        called &&
        (e instanceof Unanswered || !(e instanceof IntegrationError || e instanceof LinkEnded))
      ) {
        await done(t.send, { outcome: "lost" });
        // the line is down, or they are: the next bill would only be lost as well
        return "failed";
      }
      const why = endsRound(e);
      await done(
        t.send,
        why === null ? { outcome: "refused" } : { outcome: "later", not_made: true },
      );
      return why;
    }
    const wrong = made.total !== draft.total || made.vat !== draft.vat;
    // as it is kept there, so that a later look can tell whether somebody changed it
    let there = made;
    try {
      there = (await keyed((k, org) => provider.one(k, org, made))) ?? made;
    } catch {
      // what it answered is enough
    }
    if (!wrong) {
      await done(t.send, { outcome: "sent", there: toThere(there) });
      return null;
    }
    let left: There | null = there;
    try {
      left = await keyed((k, org) => provider.removeDraft(k, org, there));
    } catch {
      // it stays there, and the person is told so
    }
    await done(t.send, {
      outcome: "figures",
      there: toThere(there),
      removed: left === null || left.status === "deleted" || left.status === "voided",
    });
    return null;
  }

  async function file(t: Extract<SendTask, { kind: "photo" }>): Promise<string | null> {
    const say = (state: "sent" | "bad" | "later", why: string | null = null) =>
      ask("fin_send_photo", {
        p_send: t.send,
        p_worker: worker,
        p_path: t.path,
        p_state: state,
        p_why: why,
      });
    let found: Photo | null;
    try {
      found = await photo(t.path);
    } catch {
      await say("later");
      return null;
    }
    const kind = found && PHOTO_KINDS[found.type];
    if (!found || !kind || found.bytes.byteLength > MOST_PHOTO || !isKind(found)) {
      const big = found && kind && found.bytes.byteLength > MOST_PHOTO;
      await say("bad", !found ? "gone" : big ? "big" : "kind");
      return null;
    }
    const { type, bytes } = found;
    try {
      await keyed((k, org) =>
        provider.attach(
          k,
          org,
          { id: t.external_id, credit: t.credit },
          // the same name for the same page: a second try replaces the first
          { name: `page-${t.n}.${kind}`, type, bytes },
        ),
      );
    } catch (e) {
      const why = endsRound(e);
      await (why === null ? say("bad", "refused") : say("later"));
      return why;
    }
    await say("sent");
    return null;
  }

  async function remove(t: Extract<SendTask, { kind: "remove" }>): Promise<string | null> {
    let there: There | null;
    try {
      there = await keyed((k, org) =>
        provider.removeDraft(k, org, { id: t.external_id, credit: t.credit, print: t.print }),
      );
    } catch (e) {
      // the database counted the try already, and asks again later
      return endsRound(e);
    }
    await ask("fin_send_removed", {
      p_send: t.send,
      p_worker: worker,
      p_there: there && toThere(there),
    });
    return null;
  }

  const dayFull = () => (provider.callsLeft?.() ?? KEPT_CALLS) < KEPT_CALLS;
  // a bill that comes back again and again must not keep a round busy
  const seen = new Map<string, number>();
  while (Date.now() < until) {
    if (dayFull()) return "day";
    const t = await ask<SendTask | null>("fin_send_next", {
      p_link: link,
      p_worker: worker,
      p_bills: bills,
    });
    if (t === null) return null;
    const times = (seen.get(t.send + t.kind) ?? 0) + 1;
    if (times > (t.kind === "photo" ? 20 : 3)) return "busy";
    seen.set(t.send + t.kind, times);
    const why =
      t.kind === "photo" ? await file(t) : t.kind === "remove" ? await remove(t) : await bill(t);
    if (why !== null) return why === "busy" && dayFull() ? "day" : why;
  }
  return "busy";
}
