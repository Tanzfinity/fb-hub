import { tellStuck } from "@/lib/stuck";
import type { PageFile } from "./bill-pages";

/**
 * Bills that wait on this phone, photos and all, until there is a signal. Photos are too large for localStorage (where counts
 * of tills wait), so they are kept in IndexedDB. The database stores each bill once, however often it is sent: see clientId.
 */
export type KeptBill = {
  clientId: string;
  userId: string;
  orgSlug: string;
  orgId: string;
  location: string;
  supplier: string | null;
  supplierName: string | null;
  delivery: string | null;
  pages: PageFile[];
  /** The clock of the phone when it was sent, for the list. */
  at: string;
  /** What the server said, when it refused. It is not sent again until the person says so. */
  refused?: string;
};

export type Send = {
  /** Puts one page in the bucket. Throws without a connection; false when it was refused. */
  upload: (bill: KeptBill, page: PageFile) => Promise<string | false>;
  /** Tells the database. Throws without a connection. */
  hand: (
    bill: KeptBill,
    paths: string[],
  ) => Promise<{ ok: boolean; message?: string; retry?: boolean }>;
  /** Said when a page was refused. */
  refusedPage: string;
};

/** One bill, photos first. `later`: the connection went, so it stays. */
export async function sendBill(
  bill: KeptBill,
  { upload, hand, refusedPage }: Send,
): Promise<{ state: "sent" | "later" } | { state: "refused"; message: string }> {
  try {
    const paths: string[] = [];
    for (const page of bill.pages) {
      const path = await upload(bill, page);
      if (path === false) return { state: "refused", message: refusedPage };
      paths.push(path);
    }
    const said = await hand(bill, paths);
    if (said.ok) return { state: "sent" };
    return said.retry ? { state: "later" } : { state: "refused", message: said.message ?? "" };
  } catch (error) {
    tellStuck(error);
    return { state: "later" };
  }
}

const NAME = "fbhub.bills.v1";
const STORE = "bills";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const ask = indexedDB.open(NAME, 1);
    ask.onupgradeneeded = () => ask.result.createObjectStore(STORE, { keyPath: "clientId" });
    ask.onsuccess = () => resolve(ask.result);
    ask.onerror = () => reject(ask.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>) {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const ask = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(ask.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const keepBill = (bill: KeptBill) => run("readwrite", (s) => s.put(bill));
export const forgetBill = (clientId: string) => run("readwrite", (s) => s.delete(clientId));

/** What this person has waiting in this business, oldest first. Nothing where the browser keeps nothing. */
export async function keptBills(userId: string, orgId: string): Promise<KeptBill[]> {
  try {
    const all = (await run("readonly", (s) => s.getAll())) as KeptBill[];
    return all
      .filter((b) => b.userId === userId && b.orgId === orgId)
      .sort((a, b) => a.at.localeCompare(b.at));
  } catch {
    return [];
  }
}
