/**
 * What a file says about time, and whether that is enough. Pure. A profit and loss is saved month by month, so a year
 * read as one month would be wrong by twelve times and still add up. periodVerdict() is the only place that decides:
 *
 *  - proved: each column that is read is clearly one month;
 *  - ask: a month can be meant, and the person has to say so. This is the answer to every doubt;
 *  - refuse: the file names no single month for the amounts, or another one than the person chose.
 *
 * verdicts.test.ts holds every wording that has come up. Add to it rather than adding special cases here.
 */
import { addMonths } from "../months";

/** Why the person is asked. */
export type Unproved =
  /** It says when the period ends, not when it starts. */
  | "end"
  /** Its days are not those of a calendar month: 29 November to 26 December. */
  | "notWhole"
  /** A year or another longer period stands above the amounts. */
  | "longer"
  /** The file speaks of the year so far. */
  | "toDate"
  /** Month after month no account ever falls (parse.ts). */
  | "addedUp"
  | "trialBalance"
  | "notSaid";

/** `also`: the other months the same words can mean. `why` null: it is that month from its first day to its last. */
export type OneMonth = { month: string; also: string[]; why: Unproved | null };
/** More than one month, in the words of the file. `end`: the month it ends in. */
export type Longer = { longer: "toDate" | "months"; text: string; end: string | null };

const NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const NAME =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const DAY = "(\\d{1,2})(?:st|nd|rd|th)?";

/**
 * A date in the text. `year` null: "January" of "January to December 2026". `month` 0: a year alone, and `financial`
 * when it is written as one (FY27, 2026/27).
 */
type Mention = { day: number | null; month: number; year: number | null; financial?: true };
const nameOf = (v: string) => NAMES.indexOf(v.slice(0, 3).toLowerCase()) + 1;
const yearOf = (v: string) => (v.length === 2 ? 2000 + +v : +v);
const YEAR: Mention = { day: null, month: 0, year: null };

/** Tried in this order; each match becomes one mark in the text. */
const DATES: [RegExp, (m: string[]) => Mention | null][] = [
  [
    /\bfy\s?'?(20\d{2}|\d{2})(?:\s?[/-]\s?(?:20)?\d{2})?\b/gi,
    (m) => ({ ...YEAR, year: yearOf(m[1]), financial: true }),
  ],
  // 2026/27, tight: before "27 - December 2026" is read as a day
  [
    /\b(20\d{2})[/-]((?:20)?\d{2})\b(?![/-]\d)/g,
    (m) => (yearOf(m[2]) === +m[1] + 1 ? { ...YEAR, year: +m[1], financial: true } : null),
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
    (m) => (yearOf(m[2]) === +m[1] + 1 ? { ...YEAR, year: +m[1], financial: true } : null),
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
/** Each date becomes one character, so that the words around it can be read: a month, or a year alone. */
const MONTH_MARK = 0xe100;
const YEAR_MARK = 0xf000;
const plain = (marked: string) =>
  marked.replace(/[\ue100-\uefff]/g, "#").replace(/[\uf000-\uf8ff]/g, "~");

/** The year so far, and totals that run on. Not "month to date" or "period to date": those are in one period. */
const TO_DATE =
  /\b(?:ytd|(?:year|yr)[\s-]?to[\s-]?date|(?<!\b(?:month|period)[\s-])to[\s-]date|cumulative|accumulated|running totals?|ltm|(?:rolling|moving|trailing) (?:\d|twelve|annual|year|total)\w*)\b|\b(?:year|yr) to #/i;
const PERIOD_TO_DATE = /\b(?:ptd|period[\s-]to[\s-]date)\b/i;
/** "December 2026 with year to date": the month, and the year so far beside it. */
const WITH_TO_DATE =
  /(?:\b(?:with|and|plus|including|incl\.?)|[&+])\s+(?:the\s+)?(?:ytd|(?:year|yr)[\s-]?to[\s-]?date|cumulative)\b/i;
/** A year and the dates that belong to it: "Year ended #", "Accounting year: # - #", "Financial year ~". */
const YEAR_OF =
  /\b(?:years?|yrs?|y\/e|ye)\b\W*(?:(ended|ending|ends?|to|from|starts?|starting|beginning)\b\W*)?(?:~|#(\s*(?:-|to|until|through)\s*#)?)/i;
const YEAR_WORD = /\b(?:years?|yrs?|annual|y\/e|ye)\b/i;
const LONG =
  /\b(?:h[12]|q[1-4])\b|\bhalf[\s-]year|\bquarter (?:ended|ending|to|[1-4])\b|\b(?:1st|2nd|3rd|4th|first|second|third|fourth|last) quarter\b|\b(?:[2-9]|\d{2}|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|eighteen)[\s-]?months?\b/i;
const WEEKS = /\b(\d{1,2})[\s-]?weeks?\b/i;
const END =
  /\b(?:ended|ending|ends?|as at|as of|up to|to|until|at)\b(?: date)?\W*(?:month \d+\W*)?#/i;
const START = /\b(?:from|start(?:s|ing)?|begin(?:s|ning)?)\b(?: date)?\W*(?:month \d+\W*)?#/i;
const COMPARED = /\b(?:vs?\.?|versus|compared|against|prior|previous|last year)\b.*$/i;

/** "Period 9" of a year: one period, though not which month. "Periods 1 to 9" are more. */
const ONE_PERIOD =
  /\b(?:period|month|pd|p)[\s.:]?\s*(?:no\.?\s*)?\d{1,2}\b(?!\s*(?:-|to|until|through|&|and|,)\s*(?:(?:period|month|p)\s*)?\d)/i;

const DAY_MS = 86_400_000;
/** Four or five weeks, as a hotel that counts in weeks has them. */
const SHORTEST = 28;
const LONGEST = 35;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const first = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}-01`;
const at = (m: Mention, day: number) => Date.UTC(m.year!, m.month - 1, day);

type Claim =
  | (OneMonth & { until: Mention })
  | Longer
  /** One side of a range that two cells or rows share. */
  | { start: Mention; text: string }
  /** A date and nothing more. */
  | { date: Mention };

const daysOf = (from: number, to: number) => {
  const days = new Map<string, number>();
  for (let d = from; d <= to; d += DAY_MS) {
    const m = `${new Date(d).toISOString().slice(0, 7)}-01`;
    days.set(m, (days.get(m) ?? 0) + 1);
  }
  return [...days].sort((a, b) => b[1] - a[1]).map(([m]) => m);
};
/** The month a period of about four weeks belongs to: the one with most of its days. */
function about(from: number, until: Mention, why: Unproved): Claim {
  const [month, ...also] = daysOf(from, at(until, until.day!));
  return { month, also, why, until };
}
/** Ends there, and nobody says when it starts. */
const endsOn = (m: Mention): Claim => {
  const until = { ...m, day: m.day ?? lastDay(m.year!, m.month) };
  return about(at(until, until.day - SHORTEST + 1), until, "end");
};
function range(a: Mention, b: Mention, text: string): Claim {
  const from = at(a, a.day ?? 1);
  const until = { ...b, day: b.day ?? lastDay(b.year!, b.month) };
  const days = Math.round((at(until, until.day) - from) / DAY_MS) + 1;
  if (a.year === b.year && a.month === b.month && days > 0) {
    const whole = (a.day ?? 1) === 1 && until.day === lastDay(b.year!, b.month);
    return { month: first(b.year!, b.month), also: [], why: whole ? null : "notWhole", until };
  }
  // "Report 05/01/2027 December 2026" is no range: the one without a day is probably the month.
  if (days <= 0) {
    const [is, other] = a.day !== null && b.day === null ? [b, a] : [a, b];
    const also = [first(other.year!, other.month)];
    return { month: first(is.year!, is.month), also, why: "notWhole", until: is };
  }
  if (days >= SHORTEST && days <= LONGEST) return about(from, until, "notWhole");
  return { longer: "months", text, end: first(b.year!, b.month) };
}

/** `rest`: the words that say nothing about time. */
function readText(cell: string): { claims: Claim[]; rest: string } {
  const text = cell.replace(/[\u2012-\u2014\u2212]/g, "-");
  let marked = text;
  const found: Mention[] = [];
  DATES.forEach(([words, read], i) => {
    // The last one looks at what follows, which is a mark by then.
    const source = i === DATES.length - 1 ? marked.replace(/[\ue100-\uefff]/g, "#") : marked;
    const hits = [...source.matchAll(words)].reverse();
    for (const hit of hits) {
      const m = read(hit as string[]);
      if (!m) continue;
      found.push(m);
      marked =
        marked.slice(0, hit.index) +
        String.fromCharCode((m.month ? MONTH_MARK : YEAR_MARK) + found.length - 1) +
        marked.slice(hit.index + hit[0].length);
    }
  });
  // What it is compared with is not its period.
  marked = marked.replace(COMPARED, "");
  const rest = plain(marked)
    .replace(TO_DATE, " ")
    .replace(LONG, " ")
    .replace(YEAR_WORD, " ")
    .replace(WEEKS, " ")
    .replace(
      /\b(?:for|the|month|period|financial|fiscal|accounting|calendar|date|ended|ending|ends?|starts?|starting|beginning|as|at|of|from|up|to|until|through|and|with|months?|actuals?|gbp|\d{1,2}(?:st|nd|rd|th)?)\b/gi,
      " ",
    )
    .replace(/[\s#~£()&+,.:;/-]/g, "");

  /** The dates still in the text. January takes the year of December 2026, November that before January 2027. */
  const mentions = () => {
    const list = [...marked.matchAll(/[\ue100-\uefff]/g)].map(
      (m) => found[m[0].charCodeAt(0) - MONTH_MARK],
    );
    return list.map((m, i) => {
      const next = list.slice(i + 1).find((x) => x.year !== null);
      return m.year !== null || !next
        ? m
        : { ...m, year: next.year! - (m.month > next.month ? 1 : 0) };
    });
  };
  const monthOfLast = () => {
    const last = mentions().at(-1);
    return last ? first(last.year!, last.month) : null;
  };
  const claims: Claim[] = [];
  const longer = (kind: Longer["longer"], end: string | null) =>
    claims.push({ longer: kind, text, end });
  const drop = (from: number, length: number) =>
    (marked = `${marked.slice(0, from)} ${marked.slice(from + length)}`);

  const beside = WITH_TO_DATE.exec(marked);
  if (beside) {
    longer("toDate", null);
    drop(beside.index, beside[0].length);
  }
  if (TO_DATE.test(plain(marked))) {
    longer("toDate", monthOfLast());
    return { claims, rest };
  }
  // The year first: a month beside it can still be the month of the amounts.
  const year = YEAR_OF.exec(plain(marked));
  const isDated = mentions().length > 0;
  if (year) {
    const [all, joins, second] = year;
    const before = mentions().slice(
      0,
      [...plain(marked.slice(0, year.index)).matchAll(/#/g)].length,
    );
    const [a, b] = mentions().slice(before.length);
    const isRange = second !== undefined && a && b && at(a, a.day ?? 1) < at(b, b.day ?? 28);
    const end = isRange ? b : /^(?:from|start|begin)/i.test(joins ?? "") ? null : a;
    if (all.endsWith("~")) {
      longer("months", null);
      drop(year.index, all.length);
    } else if (!isRange && !joins && a.day === null) {
      // "Financial year, December 2026"
      longer("months", null);
      drop(year.index, all.length - 1 - (second?.length ?? 0));
    } else {
      longer("months", end ? first(end.year!, end.month) : null);
      drop(year.index, all.length - (isRange ? 0 : (second?.length ?? 0)));
    }
  } else if (YEAR_WORD.test(plain(marked)) && (isDated || rest === "")) {
    longer("months", null);
  } else if (isDated && found.some((m) => m.financial)) longer("months", null);

  const words = plain(marked);
  const months = mentions();
  const weeks = WEEKS.exec(words);
  if (
    (LONG.test(words) && (months.length || rest === "")) ||
    (weeks && +weeks[1] > 5 && months[0])
  ) {
    longer("months", monthOfLast());
    return { claims, rest };
  }
  const last = months.at(-1);
  if (!last) {
    // "2026" says a year; "Hotel 2026 Ltd" does not.
    if (
      claims.length === 0 &&
      words.includes("~") &&
      (rest === "" || /\b(?:accounts|profit)\b/i.test(text) || found.some((m) => m.financial))
    )
      longer("months", null);
    return { claims, rest };
  }
  const fromDay = /\b(\d{1,2})(?:st|nd|rd|th)?\s*(?:-|to)\s*#/i.exec(words);
  const isMonth = /\bmonth\b(?! \d)/i.test(words);
  if (months.length > 1) claims.push(range(months[0], last, text));
  else if (fromDay && last.day !== null)
    claims.push(range({ ...last, day: +fromDay[1] }, last, text));
  else if (weeks && last.day !== null)
    claims.push(about(at(last, last.day - 7 * +weeks[1] + 1), last, "end"));
  else if (START.test(words) && !isMonth) claims.push({ start: last, text });
  else if (isMonth || (last.day === null && !END.test(words))) {
    const whole =
      last.day === null || last.day === 1 || last.day === lastDay(last.year!, last.month);
    claims.push(
      whole
        ? {
            month: first(last.year!, last.month),
            also: [],
            why: PERIOD_TO_DATE.test(words) ? "end" : null,
            until: last,
          }
        : endsOn(last),
    );
  } else if (END.test(words)) claims.push(endsOn(last));
  else claims.push({ date: last });
  return { claims, rest };
}

/** The period a column heading names and nothing else ("Dec 2026 Budget" is not December). */
export function periodOfHeading(cell: string): OneMonth | Longer | null {
  const { claims, rest } = readText(cell);
  if (rest !== "" || claims.length === 0) return null;
  const longer = claims.find((c) => "longer" in c);
  const one = claims.find((c) => "month" in c);
  if (longer?.longer === "toDate" || (longer && !one)) return longer;
  if (one) return { month: one.month, also: one.also, why: longer ? "longer" : one.why };
  const alone = claims[0];
  if (!("date" in alone)) return null;
  // A spreadsheet keeps "Dec 2026" as 01/12/2026. Any other day is where something ends.
  const { day, month, year } = alone.date;
  if (day === 1) return { month: first(year!, month), also: [], why: null };
  const end = endsOn(alone.date) as OneMonth;
  return { month: end.month, also: end.also, why: end.why };
}

/** When the report was made, not what it covers. */
const MADE =
  /\b(?:printed|prepared|exported|generated|created|produced|downloaded|extracted|compiled|issued|updated|saved|dated|run|report(?:ed)? (?:date|run|on)|date of report)\b/i;
/** A cell whose date stands in the next one. */
const LABEL =
  /:$|^(?:date )?(?:from|to)$|\b(?:ended|ending|as at|as of|to|from|month|period|year|for|date|starts?|ends?)$/i;

/** What the rows above the table say. `dates`: a last day of a month alone, which may be when it was printed. */
export type Titles = {
  months: OneMonth[];
  longer: Longer[];
  dates: OneMonth[];
  /** A numbered period of a year, without a date. */
  isOnePeriod: boolean;
};

export function readTitles(rows: string[][]): Titles {
  const claims: { claim: Claim; text: string }[] = [];
  let isOnePeriod = false;
  for (const row of rows) {
    // A merged title is there once for each of its columns.
    const cells = row.map((c) => c.trim()).filter((c, i, all) => c && c !== all[i - 1]);
    // 29/11/2026 | to | 26/12/2026
    for (let i = cells.length - 2; i > 0; i--)
      if (/^(?:to|until|through|[-\u2013])$/i.test(cells[i]) && /\d/.test(cells[i - 1]))
        cells.splice(i - 1, 3, cells.slice(i - 1, i + 2).join(" "));
    for (let i = 0; i < cells.length; i++) {
      let text = cells[i];
      const alone = !/\d/.test(text);
      if (alone && LABEL.test(text) && i + 1 < cells.length) text = `${text} ${cells[++i]}`;
      else if (alone && MADE.test(text)) i++;
      if (MADE.test(text)) continue;
      const read = readText(text).claims;
      claims.push(...read.map((claim) => ({ claim, text })));
      if (
        ONE_PERIOD.test(text) &&
        read.every((c) => "longer" in c && c.longer === "months" && !c.end)
      )
        isOnePeriod = true;
    }
  }
  // "From" and "To" on two rows or in two cells are one range.
  const start = claims.findIndex(({ claim }) => "start" in claim);
  if (start >= 0) {
    const { claim, text } = claims[start] as { claim: { start: Mention }; text: string };
    const ends = ({ claim: c }: { claim: Claim }) =>
      "date" in c || ("month" in c && c.why !== null);
    const end = claims.findIndex((c, i) => i > start && ends(c));
    const until = end < 0 ? null : claims[end].claim;
    const both = until ? `${text}, ${claims[end].text}` : text;
    const joined: Claim = !until
      ? { longer: "months", text, end: null }
      : range(
          claim.start,
          "date" in until ? until.date : (until as { until: Mention }).until,
          both,
        );
    if (end >= 0) claims.splice(end, 1);
    claims.splice(start, 1, { claim: joined, text: both });
  }
  const list = claims.map((c) => c.claim);
  return {
    months: list.filter((c) => "month" in c),
    longer: list.filter((c) => "longer" in c),
    dates: list.flatMap((c) =>
      "date" in c && c.date.day === lastDay(c.date.year!, c.date.month)
        ? [endsOn(c.date) as OneMonth]
        : [],
    ),
    isOnePeriod,
  };
}

// The verdict --------------------------------------------------------------------------

/** Two or more months in a row: then each column is one of them. */
function sideBySide(months: string[]) {
  const all = [...new Set(months)].sort();
  return all.length > 1 && all.every((m, i) => i === 0 || addMonths(all[i - 1], 1) === m);
}
const means = (p: OneMonth, month: string) => p.month === month || p.also.includes(month);

export type Verdict =
  /** `month`: the month of a column of amounts without one, if the file or the person names it. */
  | { ask: Unproved | null; month: string | null }
  | {
      refuse: "notOneMonth" | "titleMonth" | "titleColumn";
      /** The words of the longer period, or the two months. */
      names: string[];
    };

export function periodVerdict({
  titles,
  columns,
  isMonthColumn,
  isTrialBalance,
  chosen,
}: {
  titles: Titles;
  /** The columns that name a month. None: one column of amounts, or debit and credit. */
  columns: OneMonth[];
  /** The one column is called "Month" or "This month". */
  isMonthColumn: boolean;
  isTrialBalance: boolean;
  chosen: string | null;
}): Verdict {
  const { months: named, longer, dates } = titles;
  const isToDate = longer.some((l) => l.longer === "toDate");
  const tooLong = (): Verdict => ({
    refuse: "notOneMonth",
    names: [...new Set(longer.map((l) => l.text))],
  });

  if (columns.length) {
    const months = [...new Set(columns.map((c) => c.month))];
    // "Year ended 31 December 2026" above "31 Dec 2026": where the year ends, not a month.
    const isYearEnd = (c: OneMonth) =>
      c.why === "end" && longer.some((l) => l.end?.slice(4) === c.month.slice(4));
    if (columns.every(isYearEnd)) return tooLong();
    const isNamed = (month: string) => named.some((n) => means(n, month));
    if (months.length === 1 && named.length && !columns.some((c) => isNamed(c.month)))
      return { refuse: "titleColumn", names: [named[0].month, months[0]] };
    const settled = (c: OneMonth) => named.some((n) => n.why === null && n.month === c.month);
    const open = columns.find((c) => c.why !== null && !settled(c));
    const clear = sideBySide(months);
    const ask = isToDate
      ? "toDate"
      : open
        ? open.why
        : longer.length && !clear
          ? "longer"
          : months.length === 1 && named.length && named.every((n) => n.why)
            ? named[0].why
            : null;
    return { ask, month: null };
  }

  const could = named.length ? named : dates;
  if (named.length === 0 && longer.length && !isMonthColumn && !titles.isOnePeriod)
    return tooLong();
  if (named.length && chosen && !named.some((n) => means(n, chosen)))
    return { refuse: "titleMonth", names: [named[0].month, chosen] };
  const months = [...new Set(could.map((n) => n.month))];
  const month = chosen ?? (months.length === 1 ? months[0] : null);
  const one = could.find((n) => month !== null && means(n, month));
  const ask = isTrialBalance
    ? "trialBalance"
    : isToDate
      ? "toDate"
      : longer.length
        ? "longer"
        : isMonthColumn || (months.length === 1 && could.some((n) => n.why === null))
          ? null
          : (one?.why ?? (months.length > 1 ? "longer" : "notSaid"));
  return { ask, month };
}
