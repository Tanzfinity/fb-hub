// The key of one link, for one piece of work. The database says who may renew (one worker, 60 seconds), this does it:
// take → renew if asked → keep → work. A refused key is renewed once; refused again, the business signs in again.
import { IntegrationError } from "../errors.ts";
import { packKeys, unpackKeys, type AccountsProvider, type Keys } from "./provider.ts";

export type Taken = {
  state: "ready" | "renew" | "wait" | "off" | "sign_in_again";
  key: string | null;
  external_id: string;
};
/** public.fin_link_take_key, fin_link_keep_key and fin_link_lost, as the service role. */
export type KeyStore = {
  take: (rejected: boolean) => Promise<Taken | null>;
  keep: (key: string, expiresAt: string) => Promise<boolean>;
  lost: (key: string | null) => Promise<void>;
};

export class LinkEnded extends Error {
  readonly why: "off" | "sign_in_again";
  constructor(why: "off" | "sign_in_again") {
    super(why);
    this.why = why;
    this.name = "LinkEnded";
  }
}

/** A practice system has no key. */
export const NO_KEYS: Keys = { access: "", refresh: "", expiresAt: "" };

const isAuth = (e: unknown) => e instanceof IntegrationError && e.code === "auth";
/** Xero has said no, and would say it again. After anything else the answer may be lost and a new key made. */
const isNo = (e: unknown) =>
  isAuth(e) ||
  (e instanceof IntegrationError && (e.code === "config" || e.code === "rate_limited"));

export async function withKeys<T>(
  provider: AccountsProvider,
  store: KeyStore,
  work: (keys: Keys, org: string) => Promise<T>,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
): Promise<T> {
  /** The old key is dead half an hour after Xero gave the new one, so one failed save is not the end. */
  async function keep(raw: string, expiresAt: string) {
    for (let tries = 1; ; tries++) {
      try {
        return await store.keep(raw, expiresAt);
      } catch (e) {
        if (tries === 3) throw e;
        await sleep(500 * tries);
      }
    }
  }
  async function open(refused: string | null) {
    let overtaken = false;
    let asked = 0;
    for (let tries = 0; ; tries++) {
      let t = await store.take(false);
      // another worker may have renewed it since: then that one is tried, not renewed again
      if (refused !== null && t?.state === "ready" && t.key === refused) t = await store.take(true);
      if (!t || t.state === "off") throw new LinkEnded("off");
      if (t.state === "sign_in_again") throw new LinkEnded("sign_in_again");
      if (t.state === "wait") {
        if (tries === 9)
          throw new IntegrationError("timeout", "another worker is renewing the key");
        await sleep(2000);
        continue;
      }
      if (provider.key === "mock_xero") return { raw: null, keys: NO_KEYS, org: t.external_id };
      if (t.key === null) throw new IntegrationError("config", "there is no key");
      if (t.state === "ready") return { raw: t.key, keys: unpackKeys(t.key), org: t.external_id };
      let fresh: Keys;
      try {
        fresh = await provider.renew(unpackKeys(t.key));
      } catch (e) {
        if (isAuth(e)) {
          await store.lost(t.key);
          throw new LinkEnded("sign_in_again");
        }
        // The old key works for half an hour more, and the next night's try is an hour away: again at once, with a new lease.
        if (isNo(e) || ++asked === 3) throw e;
        await sleep(1000 * asked);
        continue;
      }
      const raw = packKeys(fresh);
      if (await keep(raw, fresh.expiresAt)) return { raw, keys: fresh, org: t.external_id };
      // ended, signed in again or renewed by another worker while Xero was answering: asking again says which
      if (overtaken) throw new IntegrationError("timeout", "another worker keeps renewing the key");
      overtaken = true;
    }
  }

  const first = await open(null);
  try {
    return await work(first.keys, first.org);
  } catch (e) {
    if (!isAuth(e)) throw e;
  }
  const second = await open(first.raw);
  try {
    return await work(second.keys, second.org);
  } catch (e) {
    if (!isAuth(e)) throw e;
    await store.lost(second.raw);
    throw new LinkEnded("sign_in_again");
  }
}
