import { z } from "zod";
import { formatDate } from "@/core/time";

/**
 * The shape of a Copilot answer and the faithfulness guard that checks it before anyone sees
 * it. Every statement carries a label and the sources it rests on; a statement with a figure
 * that the data of its cited sources does not hold is removed, so the assistant cannot pass
 * off invented numbers as records. The guard is a heuristic: see guardStatements().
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
Every figure you write must be a value in the tool results you cite, written in digits, and dates and times exactly as given. Never invent figures, names or events.`;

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
const DATE_OR_TIME = /\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2}|\b\d{1,2}[:.]\d{2}\b/;
// A number not glued to a letter (S1, B12) or to another number's punctuation.
const DIGITS =
  /(?<![\p{L}\d.,/:])(£\s?)?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?:st|nd|rd|th)?(?![\p{L}\d])(\s*%|\s+\p{L}+)?/gu;

const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
  dozen: 12,
};
const TENS = "twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety";
const ONES = "one|two|three|four|five|six|seven|eight|nine";
const WORDS = new RegExp(
  `(?<!\\bno\\s)\\b(?:(${TENS})[- ](${ONES})|(${Object.keys(NUMBER_WORDS).join("|")}))\\b(\\s+\\p{L}+)?`,
  "giu",
);

/**
 * What a figure measures, judged from the word after it, and the data keys that can hold such
 * a value. A figure with no recognised unit may match a value under any key.
 */
const UNIT_KEYS: { unit: RegExp; key: RegExp }[] = [
  { unit: /^(hours?|hrs?)$/i, key: /hour|hrs/i },
  { unit: /^(minutes?|mins?)$/i, key: /minute|mins/i },
  { unit: /^covers?$/i, key: /cover/i },
  { unit: /^(days?|nights?)$/i, key: /day|night/i },
  { unit: /^weeks?$/i, key: /week/i },
  { unit: /^(%|per ?cent|percent)$/i, key: /percent|pct|rate|ratio/i },
  { unit: /^(pence|p|pounds?|gbp)$/i, key: /pence|cost|amount|total|price|spend|value/i },
];

export type Figure = { value: string; unit: string | null };

const normalise = (n: number) => String(Math.round(n * 1000) / 1000);

/**
 * The figures a text states: digits (thousands separators, decimals and ordinals included),
 * money, percentages and numbers written in words. Ids, source references (S1) and the
 * phrase "no one" are not figures. Dates and times are handled by the guard.
 */
export function figuresIn(text: string): Figure[] {
  const clean = text.replace(UUID, " ");
  const out: { at: number; figure: Figure }[] = [];
  for (const m of clean.matchAll(DIGITS)) {
    const unit = m[1] ? "pounds" : (m[3]?.trim() ?? "");
    out.push({
      at: m.index ?? 0,
      figure: { value: normalise(Number(m[2].replace(/,/g, ""))), unit: unit || null },
    });
  }
  for (const m of clean.matchAll(WORDS)) {
    const value = m[1]
      ? NUMBER_WORDS[m[1].toLowerCase()] + NUMBER_WORDS[m[2].toLowerCase()]
      : NUMBER_WORDS[m[3].toLowerCase()];
    out.push({ at: m.index ?? 0, figure: { value: normalise(value), unit: m[4]?.trim() || null } });
  }
  return out.sort((a, b) => a.at - b.at).map((x) => x.figure);
}

/** What a set of tool results can support: numeric values (with their keys) and quotes. */
type Evidence = { values: Map<string, Set<string>>; quotes: Set<string> };

function addValue(ev: Evidence, n: number, key: string) {
  for (const v of [n, Math.abs(n), Math.round(n * 10) / 10, Math.round(Math.abs(n) * 10) / 10]) {
    const k = normalise(v);
    const keys = ev.values.get(k) ?? new Set<string>();
    keys.add(key);
    ev.values.set(k, keys);
  }
}

function collect(value: unknown, key: string, ev: Evidence) {
  if (typeof value === "number" && Number.isFinite(value)) {
    addValue(ev, value, key);
  } else if (typeof value === "string") {
    const s = value.trim();
    if (/^-?\d+(\.\d+)?$/.test(s)) addValue(ev, Number(s), key);
    // Text with digits in it (a date, a time, a name such as "Fridge 2") supports those
    // digits only where a statement quotes it whole.
    else if (/\d/.test(s)) ev.quotes.add(s);
  } else if (Array.isArray(value)) {
    addValue(ev, value.length, key);
    for (const v of value) collect(v, key, ev);
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) collect(v, k, ev);
  }
}

export type GuardResult = {
  statements: Statement[];
  /** Statements removed because a figure could not be traced to a cited tool result. */
  removedUntraced: number;
  /** Fact statements downgraded to "unknown" because they cited no valid source. */
  downgraded: number;
};

export type GuardContext = {
  /** Source id (S1, S2, …) → the data of the tool result that source belongs to. */
  sources: ReadonlyMap<string, unknown>;
  /** The question as asked: its figures may be repeated ("over the last 7 days"). */
  question: string;
  /** Today (YYYY-MM-DD, London): may be quoted as a date. */
  today: string;
};

function traced(text: string, ev: Evidence, question: ReadonlySet<string>): boolean {
  let rest = text.replace(UUID, " ");
  for (const q of [...ev.quotes].sort((a, b) => b.length - a.length)) {
    rest = rest.split(q).join(" ");
  }
  // A date or time not quoted exactly from a cited record (or today) is not traceable.
  if (DATE_OR_TIME.test(rest)) return false;
  return figuresIn(rest).every((f) => {
    if (question.has(f.value)) return true;
    const keys = ev.values.get(f.value);
    if (!keys) return false;
    const unit = f.unit ? UNIT_KEYS.find((u) => u.unit.test(f.unit!)) : undefined;
    return !unit || [...keys].some((k) => unit.key.test(k));
  });
}

/**
 * The faithfulness guard. A statement survives only if every figure in it is a numeric value
 * (or a count of items) in the data of the sources it cites, with a matching unit where it
 * names one, or a figure from the question. Dates, times and names containing digits must be
 * quoted exactly; digits inside them never count as values. A statement that fails is removed
 * (never shown as verified). A fact label without a valid source becomes "unknown".
 *
 * This is a heuristic, not proof: it cannot judge wording that has no figures in it.
 */
export function guardStatements(statements: Statement[], ctx: GuardContext): GuardResult {
  let removedUntraced = 0;
  let downgraded = 0;
  const out: Statement[] = [];
  const questionFigures = new Set(figuresIn(ctx.question).map((f) => f.value));
  const todayQuotes = [formatDate(ctx.today), ctx.today];
  for (const s of statements.slice(0, MAX_STATEMENTS)) {
    const sources = [...new Set(s.sources.filter((id) => ctx.sources.has(id)))];
    const ev: Evidence = { values: new Map(), quotes: new Set(todayQuotes) };
    for (const id of sources) collect(ctx.sources.get(id), "", ev);
    if (!traced(s.text, ev, questionFigures)) {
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

/** Every figure a value supports as a number (for tests and the evaluation harness). */
export function valuesIn(value: unknown): Set<string> {
  const ev: Evidence = { values: new Map(), quotes: new Set() };
  collect(value, "", ev);
  return new Set(ev.values.keys());
}
