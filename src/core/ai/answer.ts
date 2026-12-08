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
// Dates, and times such as 14:30 or 14.30 (not money such as £12.50).
const DATE_OR_TIME = /\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2}|(?<!£\s?)\b\d{1,2}[:.]\d{2}\b/;
// Every run of digits is a figure, whatever comes before it: a letter or full stop ("c.40",
// "x5", "approx.40"), or the other side of a fraction or ratio ("8/10", "3:1"). Dates and
// times are caught before this, and source references (S1) are removed first. What follows a
// number (a unit, a scale, "am") is read by tail(), so "9am", "20p" and "£5k" are figures too.
const DIGITS = /(?<!\d)([-−]?)(£\s?)?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)/gu;
/** Source references the model cites in its text (S1, S12): not figures. */
const SOURCE_REF = /\bS\d{1,2}\b/g;
/**
 * A range ("3-8", "3–8", "between 3 and 8", "from 3 to 8") is never traceable: records hold
 * values, not ranges, even when both ends happen to be values.
 */
const RANGE =
  /(?<![\d.])\d+(?:\.\d+)?\s*[-–—]\s*\d|\bbetween\s+[-−]?\d[\d.,]*\s+and\s+[-−]?\d|\bfrom\s+[-−]?\d[\d.,]*\s+to\s+[-−]?\d/giu;
/** Proportions: a figure that needs a ratio-valued field ("half", "a quarter", "½"). */
const PROPORTIONS: Record<string, number> = {
  half: 0.5,
  halves: 0.5,
  quarter: 0.25,
  quarters: 0.25,
  "½": 0.5,
  "¼": 0.25,
  "¾": 0.75,
  "⅓": 0.333,
  "⅔": 0.667,
};
const PROPORTION = /\b(half|halves|quarters?)\b|[½¼¾⅓⅔]/giu;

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
  // Ordinal words, first to twentieth.
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
  eleventh: 11,
  twelfth: 12,
  thirteenth: 13,
  fourteenth: 14,
  fifteenth: 15,
  sixteenth: 16,
  seventeenth: 17,
  eighteenth: 18,
  nineteenth: 19,
  twentieth: 20,
  // Counts and multiples written as words.
  couple: 2,
  twice: 2,
};
/** Multiples: the figure is a ratio, so it needs a ratio-valued field. */
const MULTIPLE_WORDS: Record<string, number> = { doubled: 2, tripled: 3, trebled: 3 };
/** Quantities with no exact value: never traceable to a record. */
const VAGUE_WORDS = ["several", "a few", "a handful of"];
const TENS = "twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety";
const ONES = "one|two|three|four|five|six|seven|eight|nine";
const WORDS = new RegExp(
  `(?<!\\bno\\s)\\b(?:(${TENS})[- ](${ONES})|(${[
    ...Object.keys(NUMBER_WORDS),
    ...Object.keys(MULTIPLE_WORDS),
  ].join("|")})|(${VAGUE_WORDS.join("|")}))\\b`,
  "giu",
);

const SCALE: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  mn: 1e6,
  million: 1e6,
  bn: 1e9,
  billion: 1e9,
};

/**
 * What a figure measures, judged from its unit, and the data keys that can hold such a value.
 * A figure whose unit is a separate word not listed here (a noun: "3 jobs") may match a value
 * under any key; a unit glued to the number and not listed here ("40kg") must appear in the key.
 * Money ("£", "pounds", "p", "pence") is handled separately: see MONEY_KEY.
 */
const UNIT_KEYS: { unit: RegExp; key: RegExp }[] = [
  { unit: /^(hours?|hrs?|h)$/i, key: /hour|hrs/i },
  { unit: /^(minutes?|mins?)$/i, key: /minute|mins/i },
  { unit: /^covers?$/i, key: /cover/i },
  { unit: /^(days?|nights?)$/i, key: /day|night/i },
  { unit: /^weeks?$/i, key: /week/i },
  { unit: /^(%|per ?cent|percent)$/i, key: /percent|pct|rate|ratio/i },
  { unit: /^(°c?|c|degrees?|celsius)$/i, key: /temp|celsius|degree|(^|_)c$/i },
  { unit: /^(x|fold)$/i, key: /ratio|factor|multiple/i },
  { unit: /^fraction$/i, key: /ratio|share|proportion|fraction|percent|pct/i },
];
/**
 * Money fields: by the project's convention money is stored as integer pence in a field whose
 * name contains "pence" (cost_pence, budget_pence). A money figure matches only such a field,
 * never a count ("£3" is not supported by total_open: 3).
 */
const MONEY_KEY = /pence/i;

export type Figure = {
  value: string;
  /** "pounds" or "pence" for money, "time" for 9am, "vague" for "several", else the unit. */
  unit: string | null;
  /** True when the unit was written against the number ("40kg"), not as a separate word. */
  glued?: boolean;
};

const normalise = (n: number) => String(Math.round(n * 1000) / 1000);

/** Reads what follows a number: a glued suffix, a percentage, a scale and a unit word. */
function tail(rest: string): { scale: number; unit: string | null; glued: boolean } {
  let scale = 1;
  let unit: string | null = null;
  let glued = false;
  let s = rest;
  const suffix = /^-?([\p{L}°]+)/u.exec(s);
  if (suffix) {
    const word = suffix[1].toLowerCase();
    s = s.slice(suffix[0].length);
    if (/^(st|nd|rd|th)$/.test(word)) unit = null;
    else if (/^(am|pm)$/.test(word)) return { scale, unit: "time", glued: true };
    else if (SCALE[word]) scale = SCALE[word];
    else if (word === "p") return { scale, unit: "pence", glued: true };
    else {
      unit = word;
      glued = true;
    }
  }
  const pct = /^\s*%/.exec(s);
  if (pct) return { scale, unit: "%", glued: false };
  const scaleWord = /^\s+(thousand|million|billion)\b/iu.exec(s);
  if (scaleWord) {
    scale *= SCALE[scaleWord[1].toLowerCase()];
    s = s.slice(scaleWord[0].length);
  }
  if (!unit) {
    const word = /^\s+(\p{L}+)/u.exec(s);
    if (word) {
      const w = word[1].toLowerCase();
      if (/^(am|pm)$/.test(w)) return { scale, unit: "time", glued: false };
      unit = w;
    }
  }
  return { scale, unit, glued };
}

/**
 * The figures a text states: digits (thousands separators, decimals, signs and ordinals
 * included), numbers that run into a unit or scale ("9am", "20p", "40kg", "£5k", "1.2m", "3x"),
 * money, percentages, and numbers written in words (zero to twenty, the tens, dozen, hundred,
 * first to twentieth, couple, twice, doubled), with scale words (thousand, million) applied.
 * Digits count whatever precedes them ("c.40", "x5" as a multiple, both sides of "8/10" and
 * "3:1"); proportions ("half", "a quarter", "½") are figures; a range ("3-8", "between 3
 * and 8") is a figure that can never be traced.
 * "Several" and "a few" are figures with no value. Ids, source references (S1), the phrase
 * "no one" and a "First," that starts a step are not figures. Dates and times written as
 * dates are handled by the guard.
 */
export function figuresIn(text: string): Figure[] {
  const clean = text.replace(UUID, " ").replace(SOURCE_REF, " ");
  const out: { at: number; figure: Figure }[] = [];
  for (const m of clean.matchAll(RANGE)) {
    out.push({ at: m.index ?? 0, figure: { value: "", unit: "range" } });
  }
  for (const m of clean.matchAll(PROPORTION)) {
    const value = PROPORTIONS[m[0].toLowerCase()];
    out.push({ at: m.index ?? 0, figure: { value: normalise(value), unit: "fraction" } });
  }
  for (const m of clean.matchAll(DIGITS)) {
    const at = m.index ?? 0;
    const sign = m[1] ? -1 : 1;
    const t = tail(clean.slice(at + m[0].length));
    const value = normalise(sign * Number(m[3].replace(/,/g, "")) * t.scale);
    // "x5" and "×5" state a multiple, like "5x".
    const multiple =
      !m[1] && !m[2] && /(^|[^\p{L}])[x×]$/u.test(clean.slice(Math.max(0, at - 2), at));
    const unit = m[2]
      ? t.unit === "time"
        ? "time"
        : "pounds"
      : multiple && t.unit !== "time"
        ? "x"
        : t.unit;
    out.push({ at, figure: { value, unit, glued: multiple || t.glued } });
  }
  for (const m of clean.matchAll(WORDS)) {
    const at = m.index ?? 0;
    const after = clean.slice(at + m[0].length);
    if (m[4]) {
      out.push({ at, figure: { value: "", unit: "vague" } });
      continue;
    }
    const word = (m[3] ?? "").toLowerCase();
    // "First, …", "the first is …" and "first of all" order things; they are not counts.
    if (word === "first" && /^(\s*,|\s+(is|was|of|step|thing)\b)/i.test(after)) continue;
    if (MULTIPLE_WORDS[word]) {
      out.push({ at, figure: { value: normalise(MULTIPLE_WORDS[word]), unit: "x", glued: true } });
      continue;
    }
    const base = m[1]
      ? NUMBER_WORDS[m[1].toLowerCase()] + NUMBER_WORDS[m[2].toLowerCase()]
      : NUMBER_WORDS[word];
    const t = tail(after);
    out.push({ at, figure: { value: normalise(base * t.scale), unit: t.unit } });
  }
  return out.sort((a, b) => a.at - b.at).map((x) => x.figure);
}

/** What a set of tool results can support: numeric values (with their keys) and quotes. */
type Evidence = { values: Map<string, Set<string>>; quotes: Set<string> };

function addValue(ev: Evidence, n: number, key: string) {
  // The sign is kept: a reading of -8 does not support "8", nor 8 "-8".
  for (const v of [n, Math.round(n * 10) / 10]) {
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

function supported(f: Figure, ev: Evidence, question: ReadonlySet<string>): boolean {
  if (f.unit === "time" || f.unit === "vague" || f.unit === "range") return false;
  if (f.unit && /^(pounds?|£|gbp|pence|p)$/i.test(f.unit)) {
    const n = Number(f.value);
    const pence = /^(pence|p)$/i.test(f.unit) ? n : Math.round(n * 100);
    const keys = ev.values.get(normalise(pence));
    return !!keys && [...keys].some((k) => MONEY_KEY.test(k));
  }
  if (question.has(f.value)) return true;
  const keys = ev.values.get(f.value);
  if (!keys) return false;
  const rule = f.unit ? UNIT_KEYS.find((u) => u.unit.test(f.unit!)) : undefined;
  if (rule) return [...keys].some((k) => rule.key.test(k));
  if (f.glued && f.unit) {
    // A one-letter unit not listed above ("3t", "3s") is never accepted; a longer one must
    // be a whole word of the key ("40kg" needs a key such as waste_kg, not one containing "kg").
    if (f.unit.length < 2) return false;
    return [...keys].some((k) =>
      k
        .toLowerCase()
        .split(/[^a-z0-9°]+/)
        .includes(f.unit!),
    );
  }
  return true;
}

function traced(
  text: string,
  ev: Evidence,
  question: ReadonlySet<string>,
  hasData: boolean,
): boolean {
  let rest = text.replace(UUID, " ");
  for (const q of [...ev.quotes].sort((a, b) => b.length - a.length)) {
    rest = rest.split(q).join(" ");
  }
  // A date or time not quoted exactly from a cited record (or today) is not traceable.
  if (DATE_OR_TIME.test(rest)) return false;
  const figures = figuresIn(rest);
  // With no tool data cited there is nothing a figure could come from.
  if (!hasData) return figures.length === 0;
  return figures.every((f) => supported(f, ev, question));
}

/**
 * The faithfulness guard: a heuristic, not proof. A statement survives only if every figure in
 * it (see figuresIn) is a numeric value, or a count of items, in the data of the sources it
 * cites, with a matching unit where it names one; money must match a pence field, a negative
 * figure a negative value, and a figure from the question is allowed when the statement cites
 * data. Dates, times and names containing digits must be quoted exactly; digits inside them
 * never count as values. A statement with any unmatched figure is removed, never shown (as
 * verified or as unknown); a statement citing no tool data may hold no figure at all, except
 * today's date. A fact label without a valid source becomes "unknown".
 *
 * It cannot judge wording without figures ("too warm", "improving"), and a true value in the
 * records can still be attached to the wrong subject.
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
    if (!traced(s.text, ev, questionFigures, sources.length > 0)) {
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
