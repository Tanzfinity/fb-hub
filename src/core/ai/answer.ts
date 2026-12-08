import { z } from "zod";

/**
 * The shape of a Copilot answer and the faithfulness guard that checks it before anyone sees
 * it. Every statement carries a label and the sources it rests on; a statement with a figure
 * that appears in no tool result of this run is removed, so the assistant cannot invent
 * numbers.
 */

export const STATEMENT_LABELS = [
  "verified",
  "calculated",
  "forecast",
  "recommendation",
  "unknown",
] as const;
export type StatementLabel = (typeof STATEMENT_LABELS)[number];

/** Labels that state facts: they must cite at least one source. */
const NEEDS_SOURCE: readonly StatementLabel[] = ["verified", "calculated", "forecast"];

export type Statement = { text: string; label: StatementLabel; sources: string[] };

export const MAX_STATEMENTS = 40;

/** What the model must return as its final message (JSON). */
export const ModelAnswer = z.object({
  statements: z
    .array(
      z.object({
        text: z.string().min(1).max(600),
        label: z.enum(STATEMENT_LABELS),
        sources: z.array(z.string().max(8)).max(8).default([]),
      }),
    )
    .min(1)
    .max(MAX_STATEMENTS),
});

export const ANSWER_INSTRUCTIONS = `Reply with JSON only, in this shape:
{"statements":[{"text":"...","label":"verified|calculated|forecast|recommendation|unknown","sources":["S1"]}]}
- verified: a fact read directly from a tool result; cite its source ids.
- calculated: a figure a tool calculated; cite its source ids. Never do arithmetic yourself.
- forecast: a forecast figure from a tool result; cite its source ids.
- recommendation: what the manager could do next, based on cited facts.
- unknown: what you could not check (a tool said NOT PERMITTED, failed or was not available).
Every number you write must appear in a tool result. Never invent figures, names or events.`;

/** Parses the model's final text; null if it is not a valid answer. */
export function parseModelAnswer(text: string): Statement[] | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = ModelAnswer.safeParse(JSON.parse(text.slice(start, end + 1)));
    return parsed.success ? parsed.data.statements : null;
  } catch {
    return null;
  }
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const NUMBER = /\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g;

/** Normalised numbers in a text: "08" → "8", "1,200" → "1200", "3.50" → "3.5". */
export function numbersIn(text: string): string[] {
  const clean = text.replace(UUID, " ");
  return (clean.match(NUMBER) ?? []).map((n) => String(Number(n.replace(/,/g, ""))));
}

/** Every number present anywhere in a value (tool result data), ignoring ids. */
export function numbersInValue(value: unknown, into = new Set<string>()): Set<string> {
  if (typeof value === "number" && Number.isFinite(value)) {
    into.add(String(value));
    // A whole number may also be written with one decimal place and vice versa.
    into.add(String(Math.round(value * 10) / 10));
    into.add(String(Math.abs(value)));
  } else if (typeof value === "string") {
    for (const n of numbersIn(value)) into.add(n);
  } else if (Array.isArray(value)) {
    for (const v of value) numbersInValue(v, into);
  } else if (value && typeof value === "object") {
    for (const v of Object.values(value)) numbersInValue(v, into);
  }
  return into;
}

export type GuardResult = {
  statements: Statement[];
  /** Statements removed because a figure could not be traced to a tool result. */
  removedUntraced: number;
  /** Fact statements downgraded to "unknown" because they cited no valid source. */
  downgraded: number;
};

/**
 * The faithfulness guard. `allowedNumbers` holds every number in this run's tool results and
 * in the question; `sourceIds` the sources this run actually read.
 */
export function guardStatements(
  statements: Statement[],
  allowedNumbers: ReadonlySet<string>,
  sourceIds: ReadonlySet<string>,
): GuardResult {
  let removedUntraced = 0;
  let downgraded = 0;
  const out: Statement[] = [];
  for (const s of statements.slice(0, MAX_STATEMENTS)) {
    const sources = [...new Set(s.sources.filter((id) => sourceIds.has(id)))];
    if (numbersIn(s.text).some((n) => !allowedNumbers.has(n))) {
      removedUntraced += 1;
      continue;
    }
    if (NEEDS_SOURCE.includes(s.label) && sources.length === 0) {
      downgraded += 1;
      out.push({ text: s.text, label: "unknown", sources: [] });
      continue;
    }
    out.push({ text: s.text, label: s.label, sources });
  }
  return { statements: out, removedUntraced, downgraded };
}
