/**
 * What a heading or a title says about time. Pure. A profit and loss is saved month by month, so a year read as one
 * month would be wrong by twelve times and still add up: a period counts as one month only when the words prove it.
 */

/** `proved` false: it ends in that month, and the words do not say when it starts ("Period ended 31 Dec 2026"). */
export type OneMonth = { month: string; proved: boolean };
/** More than one month, in the words of the file. */
export type ManyMonths = { many: "yearToDate" | "months"; text: string };
export type Period = OneMonth | ManyMonths;

const NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const NAME =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const DAY = "(\\d{1,2})(?:st|nd|rd|th)?";

/** A date in the text. `year` null: "January" of "January to December 2026". `month` 0: a year alone. */
type Mention = { day: number | null; month: number; year: number | null };
const nameOf = (v: string) => NAMES.indexOf(v.slice(0, 3).toLowerCase()) + 1;
const yearOf = (v: string) => (v.length === 2 ? 2000 + +v : +v);
const YEAR: Mention = { day: null, month: 0, year: null };

/** Tried in this order; each match becomes one mark in the text. */
const DATES: [RegExp, (m: string[]) => Mention | null][] = [
  [
    /\bfy\s?'?(20\d{2}|\d{2})(?:\s?[/-]\s?(?:20)?\d{2})?\b/gi,
    (m) => ({ ...YEAR, year: yearOf(m[1]) }),
  ],
  // Dec 31, 2026
  [
    new RegExp(`\\b${NAME}\\.?\\s+${DAY},?\\s+(20\\d{2})\\b`, "gi"),
    (m) => ({ day: +m[2], month: nameOf(m[1]), year: +m[3] }),
  ],
  // 31 December 2026, Dec-26. Not "Dec - 31 Dec".
  [
    new RegExp(
      `(?:\\b${DAY}(?:\\s+of)?[\\s\\-/.]*)?\\b${NAME}[\\s\\-/.',]{0,2}(20\\d{2}|\\d{2})(?![\\d/])(?!(?:st|nd|rd|th)?\\s*${NAME})`,
      "gi",
    ),
    (m) => ({ day: m[1] ? +m[1] : null, month: nameOf(m[2]), year: yearOf(m[3]) }),
  ],
  [
    /\b(20\d{2})-(\d{2})-(\d{2})\b/g,
    (m) => (+m[2] >= 1 && +m[2] <= 12 ? { day: +m[3], month: +m[2], year: +m[1] } : null),
  ],
  // 31/12/2026, 31.12.26
  [
    /\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2}|\d{2})\b/g,
    (m) =>
      +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31
        ? { day: +m[1], month: +m[2], year: yearOf(m[3]) }
        : null,
  ],
  // 12/2026 (12/26 alone could be a day and a month)
  [
    /\b(\d{1,2})[/.-](20\d{2})\b/g,
    (m) => (+m[1] >= 1 && +m[1] <= 12 ? { day: null, month: +m[1], year: +m[2] } : null),
  ],
  // 2025/26, 2025-2026: a financial year
  [
    /\b(20\d{2})\s?[/-]\s?((?:20)?\d{2})\b/g,
    (m) => (yearOf(m[2]) === +m[1] + 1 ? { ...YEAR, year: +m[1] } : null),
  ],
  [
    /\b(20\d{2})-(\d{1,2})\b/g,
    (m) => (+m[2] >= 1 && +m[2] <= 12 ? { day: null, month: +m[2], year: +m[1] } : null),
  ],
  [/(?<![\d/.-])(20\d{2})\b/g, (m) => ({ ...YEAR, year: +m[1] })],
  // The first month of a range takes its year from the second.
  [
    new RegExp(`(?:\\b${DAY}\\s+)?\\b${NAME}(?=\\s*(?:-|to|until|through|and|&|,)\\s*#)`, "gi"),
    (m) => ({ day: m[1] ? +m[1] : null, month: nameOf(m[2]), year: null }),
  ],
];
const MARK = 0xe100;

const TO_DATE = /\b(?:ytd|(?:year|yr)[\s-]?to[\s-]?date|to date|cumulative)\b|\b(?:year|yr) to #/i;
const LONG =
  /\b(?:years?|yrs?|annual|y\/e|ye|h[12]|q[1-4])\b|\bhalf[\s-]year|\bquarter (?:ended|ending|to|[1-4])\b|\b(?:1st|2nd|3rd|4th|first|second|third|fourth|last) quarter\b|\b(?:[2-9]|\d{2}|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|eighteen)[\s-]?months?\b/i;
const WEEKS = /\b(\d{1,2})[\s-]?weeks?\b/i;
const END = /\b(?:ended|ending|ends?|as at|as of|up to|to|until|at)\b\W*(?:month \d+\W*)?#/i;
const START = /\b(?:from|start(?:s|ing)?|begin(?:s|ning)?)\b\W*(?:month \d+\W*)?#/i;
const COMPARED = /\b(?:vs?\.?|versus|compared|against|prior|previous|last year)\b.*$/i;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const first = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}-01`;

type Read =
  | Period
  /** One side of a range that two cells or rows share. */
  | { start: Mention; text: string }
  /** A date and nothing more. */
  | { date: Mention };

/** `rest`: the words that say nothing about time. */
function readText(cell: string): { period: Read | null; rest: string } {
  const text = cell.replace(/[\u2012-\u2014\u2212]/g, "-");
  let marked = text;
  const found: Mention[] = [];
  DATES.forEach(([words, read], i) => {
    // The last one looks at what follows, which is a mark by then.
    const source = i === DATES.length - 1 ? marked.replace(/[\ue100-\uf8ff]/g, "#") : marked;
    const hits = [...source.matchAll(words)].reverse();
    for (const hit of hits) {
      const m = read(hit as string[]);
      if (!m) continue;
      found.push(m);
      marked =
        marked.slice(0, hit.index) +
        String.fromCharCode(MARK + found.length - 1) +
        marked.slice(hit.index + hit[0].length);
    }
  });
  // What it is compared with is not its period.
  marked = marked.replace(COMPARED, "");
  const mentions = [...marked.matchAll(/[\ue100-\uf8ff]/g)].map(
    (m) => found[m[0].charCodeAt(0) - MARK],
  );
  const plain = marked.replace(/[\ue100-\uf8ff]/g, "#");
  const rest = plain
    .replace(TO_DATE, " ")
    .replace(LONG, " ")
    .replace(WEEKS, " ")
    .replace(
      /\b(?:for|the|month|period|financial|fiscal|calendar|date|ended|ending|ends?|starts?|starting|beginning|as|at|of|from|up|to|until|through|and|months?|actuals?|gbp|\d{1,2}(?:st|nd|rd|th)?)\b/gi,
      " ",
    )
    .replace(/[\s#£()&,.:;/-]/g, "");
  const many = (kind: ManyMonths["many"]) => ({ period: { many: kind, text } as Read, rest });

  const months = mentions.filter((m) => m.month > 0);
  if (TO_DATE.test(plain)) return many("yearToDate");
  if (LONG.test(plain) && (mentions.length || rest === "")) return many("months");
  const weeks = WEEKS.exec(plain);
  if (weeks && +weeks[1] > 5 && months.length) return many("months");
  if (months.length === 0) {
    // "2026" says a year; "Hotel 2026 Ltd" does not.
    const isYear = mentions.length > 0 && (rest === "" || /\b(?:fy|accounts|profit)\b/i.test(text));
    return isYear ? many("months") : { period: null, rest };
  }
  // January takes the year of December 2026, November that of the year before January 2027.
  const dated = months.map((m, i) => {
    const next = months.slice(i + 1).find((x) => x.year !== null);
    return m.year !== null || !next
      ? m
      : { ...m, year: next.year! - (m.month > next.month ? 1 : 0) };
  });
  const last = dated.at(-1)!;
  const month = first(last.year!, last.month);
  if (new Set(dated.map((m) => `${m.year}-${m.month}`)).size > 1) return many("months");
  if (dated.length > 1 || /\b\d{1,2}(?:st|nd|rd|th)?\s*(?:-|to)\s*#/i.test(plain))
    return { period: { month, proved: true }, rest };
  if (weeks) return { period: { month, proved: false }, rest };
  if (/\bmonth\b(?! \d)/i.test(plain) || last.day === null) {
    if (last.day === null && START.test(plain)) return { period: { start: last, text }, rest };
    if (last.day === null && END.test(plain) && !/\bmonth\b(?! \d)/i.test(plain))
      return { period: { month, proved: false }, rest };
    return { period: { month, proved: true }, rest };
  }
  if (START.test(plain)) return { period: { start: last, text }, rest };
  if (END.test(plain)) return { period: { month, proved: false }, rest };
  return { period: { date: last }, rest };
}

/** The period a column heading names and nothing else ("Dec 2026 Budget" is not December). */
export function periodOfHeading(cell: string): Period | null {
  const { period, rest } = readText(cell);
  if (!period) return null;
  if (rest !== "") return null;
  if ("start" in period) return null;
  if ("date" in period) {
    const { day, month, year } = period.date;
    // A spreadsheet keeps "Dec 2026" as 01/12/2026. Any other day is where something ends.
    return { month: first(year!, month), proved: day === 1 };
  }
  return period;
}

/** When the report was made, not what it covers. */
const MADE =
  /\b(?:printed|exported|generated|created|produced|downloaded|run|report(?:ed)? (?:date|run|on)|date of report)\b/i;
/** A cell whose date stands in the next one. */
const LABEL =
  /:$|^(?:date )?(?:from|to)$|\b(?:ended|ending|as at|as of|to|from|month|period|year|for|date|starts?|ends?)$/i;

/** The period the rows above the table give, or null when they say nothing about it. */
export function periodOfTitles(rows: string[][]): Period | null {
  const reads: { period: Read; strong: boolean; text: string }[] = [];
  for (const row of rows) {
    // A merged title is there once for each of its columns.
    const cells = row.map((c) => c.trim()).filter((c, i, all) => c && c !== all[i - 1]);
    for (let i = 0; i < cells.length; i++) {
      let text = cells[i];
      const alone = !/\d/.test(text);
      if (alone && LABEL.test(text) && i + 1 < cells.length) text = `${text} ${cells[++i]}`;
      else if (alone && MADE.test(text)) i++;
      if (MADE.test(text)) continue;
      const { period } = readText(text);
      if (period) reads.push({ period, strong: /\bmonth\b(?! \d)/i.test(text), text });
    }
  }
  const starts = reads.filter((r) => "start" in r.period);
  const ends = reads.flatMap((r) => {
    if ("month" in r.period) return [{ ...r.period, text: r.text, strong: r.strong }];
    // A month's last day is where the period ends; any other date alone is probably when it was printed.
    if ("date" in r.period) {
      const { day, month, year } = r.period.date;
      return day === lastDay(year!, month)
        ? [{ month: first(year!, month), proved: false, text: r.text, strong: false }]
        : [];
    }
    return [];
  });
  const proved = ends.filter((e) => e.proved);
  const many = reads.find((r) => "many" in r.period);
  // "Financial year 2026" above "Month: December 2026" is where the month belongs.
  const month = proved.find((e) => e.strong);
  const words = (list: { text: string }[]) => [...new Set(list.map((x) => x.text))].join(", ");
  const several = new Set(ends.map((e) => e.month)).size > 1;
  if (many && "many" in many.period && !(month && !several && many.period.many === "months"))
    return many.period;
  if (starts.length) {
    const from = starts[0].period as { start: Mention };
    const begins = first(from.start.year!, from.start.month);
    if (ends.length === 0) return { many: "months", text: words(starts) };
    if (several || ends[0].month !== begins)
      return { many: "months", text: words([...starts, ...ends]) };
    return { month: begins, proved: true };
  }
  if (several) return { many: "months", text: words(ends) };
  return ends.length ? { month: ends[0].month, proved: proved.length > 0 } : null;
}
