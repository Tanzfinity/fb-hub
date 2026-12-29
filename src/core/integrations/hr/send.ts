// Sending one batch to a company that HR works with. The runner calls it for a run that belongs
// to a batch; claiming, recording the outcome and retrying stay the runner's work.
//
// The lines come from hr_partner_batch(), which reads them at this moment with allowed fields
// only. They live in memory for the length of the call: nothing here writes one to a log, an
// error or a table. What comes back goes to hr_partner_answers() (received or refused) and
// hr_partner_come_in() (everything else, which waits for a person).
import { IntegrationError } from "../errors.ts";
import type { AnyProvider, SyncContext } from "../types.ts";
import {
  HR_SHAPE,
  isHrKind,
  pickAllowed,
  SHAPE_VERSION,
  type HrKind,
  type Scalar,
} from "./shape.ts";

export type SendLine = { key: string; data: Record<string, Scalar> };
export type SendBatch = {
  /** The same at every try, so that the company can tell a repeat. */
  key: string;
  kind: HrKind;
  version: number;
  practice: boolean;
  from: string | null;
  to: string | null;
  /** The earlier batch that the company must have deleted. */
  replaces: string | null;
  fields: string[];
  lines: SendLine[];
};
/** code: no_payroll_number, unknown_person, missing_detail, not_accepted or other; never words. */
export type LineAnswer = { key: string; ok: boolean; code?: string };
export type SendResult = {
  answers: LineAnswer[];
  /** Rows in the "in" layout. */
  comeIn: Record<string, string>[];
};

export interface HrBatchStore {
  /** null: the run has nothing to do with a batch. stop: nothing may leave now. */
  batch(runId: string): Promise<Omit<SendBatch, "version"> | { stop: string } | null>;
  answers(
    runId: string,
    answers: LineAnswer[],
  ): Promise<{ received: number; refused: number; open: number }>;
  comeIn(runId: string, rows: Record<string, string>[]): Promise<void>;
}

/** What hr_partner_batch() gave, checked; anything unexpected is a stop, never a guess. */
export function readBatch(v: unknown): Awaited<ReturnType<HrBatchStore["batch"]>> {
  if (v === null || v === undefined) return null;
  const x = v as Record<string, unknown>;
  if (typeof x.stop === "string") return { stop: x.stop };
  if (
    typeof x.key !== "string" ||
    typeof x.kind !== "string" ||
    !isHrKind(x.kind) ||
    typeof x.practice !== "boolean" ||
    !Array.isArray(x.fields) ||
    !Array.isArray(x.lines)
  )
    return { stop: "layout" };
  const text = (y: unknown) => (typeof y === "string" ? y : null);
  return {
    key: x.key,
    kind: x.kind,
    practice: x.practice,
    from: text(x.from),
    to: text(x.to),
    replaces: text(x.replaces),
    fields: x.fields.filter((y): y is string => typeof y === "string"),
    lines: x.lines as SendLine[],
  };
}

export async function sendBatch<C>(
  runId: string,
  store: HrBatchStore,
  provider: AnyProvider,
  got: Exclude<Awaited<ReturnType<HrBatchStore["batch"]>>, null>,
  ctx: SyncContext<C>,
): Promise<{ received: number; refused: number; answered: number }> {
  if ("stop" in got) throw new IntegrationError("config", "sending is not allowed now");
  if (!provider.send || !provider.capabilities.push || provider.kind !== got.kind)
    throw new IntegrationError("config", "provider cannot send");
  if (provider.isMock !== got.practice)
    throw new IntegrationError("config", "practice and real do not mix");
  if (got.lines.length === 0) return { received: 0, refused: 0, answered: 0 };

  const allowed = HR_SHAPE[got.kind].out.map((x) => x.key).filter((k) => got.fields.includes(k));
  const batch: SendBatch = {
    ...got,
    version: SHAPE_VERSION,
    fields: allowed,
    lines: got.lines.map((l) => ({
      key: String(l.key),
      data: pickAllowed(got.kind, "out", l.data ?? {}, allowed),
    })),
  };
  let result: SendResult;
  try {
    result = await provider.send(ctx, batch);
  } catch (e) {
    // A provider's own message could quote what it sent, so only its code goes on.
    throw new IntegrationError(e instanceof IntegrationError ? e.code : "fault", "sending failed");
  }
  const keys = new Set(batch.lines.map((l) => l.key));
  const answers = result.answers.filter((a) => keys.has(a.key));
  const counts = await store.answers(runId, answers);
  if (result.comeIn.length > 0) await store.comeIn(runId, result.comeIn);
  // Lines without an answer are tried again, and only those.
  if (counts.open > 0) throw new IntegrationError("timeout", "lines without an answer");
  return { received: counts.received, refused: counts.refused, answered: answers.length };
}
