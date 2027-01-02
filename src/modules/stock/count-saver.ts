import { tellStuck } from "@/lib/stuck";
import { formatQuantity, parseQuantity } from "./constants";

export type CountRow = {
  value: string;
  saved: number | null;
  status: "idle" | "saving" | "saved" | "failed" | "invalid";
};
export type SendCount = (count: {
  itemId: string;
  quantity: number;
  /** The same for a retry, so a count whose answer was lost is recorded once. */
  clientId: string;
  countedAt: string;
}) => Promise<{ ok: boolean; message?: string }>;

const asTyped = (n: number) => formatQuantity(n).replace(/,/g, "");
/** The count in a box: a number, null when it cannot be read, undefined when the box is empty. */
const typed = (row: CountRow) => {
  if (row.value.trim() === "") return undefined;
  const n = parseQuantity(row.value);
  return n === null || n < 0 ? null : n;
};

/**
 * The counts of the counting screen. Each is saved when the person leaves its box; `flush` saves
 * whatever is left and waits for all of them, so that Submit can come straight after the last one.
 */
export class CountSaver {
  private state: Record<string, CountRow>;
  /** The last save of each item: the next one waits for it. */
  private chains = new Map<string, Promise<void>>();
  private listeners = new Set<() => void>();

  constructor(
    items: string[],
    counted: Record<string, number>,
    private send: SendCount,
    private onRefused: (message: string) => void = () => {},
  ) {
    this.state = Object.fromEntries(
      items.map((id): [string, CountRow] => {
        const c = counted[id];
        return c === undefined
          ? [id, { value: "", saved: null, status: "idle" }]
          : [id, { value: asTyped(c), saved: c, status: "saved" }];
      }),
    );
  }

  rows = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  private set(id: string, patch: Partial<CountRow>) {
    this.state = { ...this.state, [id]: { ...this.state[id], ...patch } };
    this.listeners.forEach((l) => l());
  }

  type(id: string, value: string) {
    this.set(id, { value, status: "idle" });
  }

  /** Items with a count, saved or still to be saved. */
  counted() {
    return Object.values(this.state).filter((r) => r.saved !== null || typeof typed(r) === "number")
      .length;
  }

  save(id: string): Promise<void> {
    const next = (this.chains.get(id) ?? Promise.resolve()).then(() => this.saveNow(id));
    this.chains.set(id, next);
    return next;
  }

  /** Saves everything still to be saved. True when every count typed is on the server. */
  async flush(): Promise<boolean> {
    await Promise.all(
      Object.keys(this.state)
        .filter((id) => this.state[id].status !== "saved")
        .map((id) => this.save(id)),
    );
    return Object.values(this.state).every((r) => r.status === "saved" || typed(r) === undefined);
  }

  private async saveNow(id: string) {
    const row = this.state[id];
    const quantity = typed(row);
    if (quantity === undefined) {
      this.set(
        id,
        row.saved === null
          ? { value: "", status: "idle" }
          : { value: asTyped(row.saved), status: "saved" },
      );
      return;
    }
    if (quantity === null) return this.set(id, { status: "invalid" });
    if (quantity === row.saved && row.status === "saved") return;
    this.set(id, { status: "saving" });
    const count = {
      itemId: id,
      quantity,
      clientId: crypto.randomUUID(),
      countedAt: new Date().toISOString(),
    };
    let ok = false;
    for (let attempt = 0; attempt < 2 && !ok; attempt++) {
      try {
        const answer = await this.send(count);
        ok = answer.ok;
        if (!ok && answer.message) {
          this.onRefused(answer.message);
          break;
        }
      } catch (error) {
        if (tellStuck(error)) break;
        // No answer: once more with the same id.
      }
    }
    // Typed over while it was on its way: the newer count has its own save.
    const same = this.state[id].value === row.value;
    this.set(id, {
      ...(ok ? { saved: quantity } : {}),
      ...(same ? { status: ok ? "saved" : "failed" } : {}),
    });
  }
}
