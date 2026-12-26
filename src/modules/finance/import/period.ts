/**
 * What a file says about time. Pure. From the numbers alone nobody can see whether a column is a month or the year so
 * far, so the person always has to say so before anything is saved (importAccounts). Here a file is refused only on
 * its structure: no month is named above a longer period, or another month than the chosen one. Any other sign of a
 * longer period is shown in the words of the file (`signs`) and decides nothing.
 *
 * verdicts.test.ts holds every wording that has come up.
 */
/**
 * `also`: the other months the same words can mean. `days`: from its first day to its last, a part of it (or four
 * weeks around it), or only where it ends.
 */
export type OneMonth = { month: string; also: string[]; days: "whole" | "part" | "end" };
/** What a column is called when it is not a month. */
export type Period = OneMonth | "toDate" | "longer";

const NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const NAME =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
/** What stands between "Oct", "Nov" and "Dec 2026". */
const JOIN = "\\.?\\s*(?:-|to|until|through|and|&|,|/|\\+)?\\s*";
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
  // The months before the last one take their year from it.
  [
    new RegExp(`(?:\\b${DAY}\\s+)?\\b${NAME}(?=${JOIN}(?:${NAME}${JOIN})*#)`, "gi"),
    (m) => ({ day: m[1] ? +m[1] : null, month: nameOf(m[2]), year: null }),
  ],
];
/** Each date becomes one character, so that the words around it can be read: a month, or a year alone. */
const MONTH_MARK = 0xe100;
const YEAR_MARK = 0xf000;
const plain = (marked: string) =>
  marked.replace(/[\ue100-\uefff]/g, "#").replace(/[\uf000-\uf8ff]/g, "~");

/** "Month 9 December 2026", "Periods 1-12 December 2026": the number is not a day. */
const NUMBERED = new RegExp(
  `\\b((?:month|period)s?\\s+(?:\\d{1,2}\\s*(?:-|to|and|&)\\s*)?(?:1[0-3]|0?\\d))(?=\\s+${NAME}\\b)(?!.*(?:\\s-\\s|\\bto\\b).*\\d)`,
  "gi",
);
/** The year so far, and totals that run on. Not "month to date" or "period to date": those are in one period. */
const TO_DATE =
  /\b(?:ytd\d*|y\.t\.d|ttm|(?:year|yr)[\s-]?to[\s-]?date|(?<!\b(?:month|period)[\s-])to[\s-]date|cumulative|accumulat(?:ed|ive)|running totals?|ltm|(?:rolling|moving|trailing) (?:\d|twelve|annual|year|total)\w*)\b/i;
/** A year and the dates that belong to it: "Year ended #", "Accounting year: # - #", "Financial year ~". */
const YEAR_OF =
  /\b(?:years?|yrs?|y\/e|ye)\b\W*(?:(ended|ending|ends?|to|from|starts?|starting|beginning)\b\W*)?(?:~|#(\s*(?:-|to|until|through)\s*#)?)/i;
const LONG =
  /\b(?:years?|yrs?|annual|y\/e|ye|h[12]|q[1-4]|quarters?|half[\s-]year(?:ly)?|(?:[2-9]|\d{2}|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|eighteen)[\s-]?months?|(?:periods?|months?)\s*\d{1,2}\s*(?:-|to|through|and|&)\s*(?:(?:period|month)\s*)?\d{1,2})\b/i;
const WEEKS = /\b(\d{1,2})[\s-]?weeks?\b/i;
const isLong = (words: string) => LONG.test(words) || +(WEEKS.exec(words)?.[1] ?? 0) > 5;
const END =
  /\b(?:ended|ending|ends?|as at|as of|up to|to|until|at)\b(?: date)?\W*(?:month \d+\W*)?#/i;
const START = /\b(?:from|start(?:s|ing)?|begin(?:s|ning)?)\b(?: date)?\W*(?:month \d+\W*)?#/i;
/** What the amounts are compared with: its dates are not theirs. */
const COMPARED = /\b(?:vs?\.?|versus|compared|against|prior|previous|last year)\b.*$/i;
const LAST_YEAR = /\b(?:prior|previous|last) years?\b(?!\s*to\b)/gi;
/** "Month: December", with the year somewhere else or nowhere. */
const BARE = new RegExp(`(?:^\\W*|\\bmonth\\W+(?:of\\s+)?)${NAME}\\W*$`, "i");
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
  /** More than one month. `end`: the month it ends in. */
  | { long: string | null }
  /** One side of a range that two cells or rows share. */
  | { start: Mention }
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
function about(from: number, until: Mention, days: OneMonth["days"]): Claim {
  const [month, ...also] = daysOf(from, at(until, until.day!));
  return { month, also, days, until };
}
/** Ends there, and nobody says when it starts. */
const endsOn = (m: Mention): Claim => {
  const until = { ...m, day: m.day ?? lastDay(m.year!, m.month) };
  return about(at(until, until.day - SHORTEST + 1), until, "end");
};
function range(a: Mention, b: Mention): Claim {
  const from = at(a, a.day ?? 1);
  const until = { ...b, day: b.day ?? lastDay(b.year!, b.month) };
  const days = Math.round((at(until, until.day) - from) / DAY_MS) + 1;
  if (a.year === b.year && a.month === b.month && days > 0) {
    const whole = (a.day ?? 1) === 1 && until.day === lastDay(b.year!, b.month);
    return { month: first(b.year!, b.month), also: [], days: whole ? "whole" : "part", until };
  }
  // "Report 05/01/2027 December 2026" is no range: the one without a day is probably the month.
  if (days <= 0) {
    const [is, other] = a.day !== null && b.day === null ? [b, a] : [a, b];
    const also = [first(other.year!, other.month)];
    return { month: first(is.year!, is.month), also, days: "part", until: is };
  }
  if (days >= SHORTEST && days <= LONGEST) return about(from, until, "part");
  return { long: first(b.year!, b.month) };
}

type Read = {
  claims: Claim[];
  /** It speaks of the year so far, or of another longer period. */
  words: "toDate" | "longer" | null;
  /** The words that say nothing about time. */
  rest: string;
  /** A calendar year, and a month without a year: "Year 2026 Month December". */
  year: number | null;
  bare: number | null;
};

function readText(cell: string): Read {
  let marked = cell.replace(/[\u2012-\u2014\u2212]/g, "-").replace(NUMBERED, "$1,");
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
  const all = plain(marked).replace(LAST_YEAR, " ");
  const isToDate = TO_DATE.test(all);
  const out: Read = {
    claims: [],
    words: isToDate ? "toDate" : isLong(all) ? "longer" : null,
    rest: all
      .replace(TO_DATE, " ")
      .replace(LONG, " ")
      .replace(WEEKS, " ")
      .replace(
        /\b(?:for|the|month|period|financial|fiscal|accounting|calendar|date|ended|ending|ends?|starts?|starting|beginning|as|at|of|from|up|to|until|through|and|with|months?|actuals?|gbp|\d{1,2}(?:st|nd|rd|th)?)\b/gi,
        " ",
      )
      .replace(/[\s#~£()&+,.:;/-]/g, ""),
    year: found.find((m) => !m.month && !m.financial)?.year ?? null,
    bare: null,
  };
  const { claims } = out;

  marked = marked.replace(COMPARED, "");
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
  // The year first: a month beside it can still be the month of the amounts.
  const year = YEAR_OF.exec(plain(marked));
  if (year) {
    const [text, joins, second = ""] = year;
    const before = plain(marked.slice(0, year.index)).split("#").length - 1;
    const [a, b] = mentions().slice(before);
    const isRange = second !== "" && at(a, a.day ?? 1) < at(b, b.day ?? 28);
    // "Financial year, December 2026" names a month.
    if (text.endsWith("~") || isRange || joins || a.day !== null) {
      const end = text.endsWith("~") || /^(?:from|start|begin)/i.test(joins ?? "") ? null : a;
      const last = isRange ? b : end;
      claims.push({ long: last && first(last.year!, last.month) });
      const length = text.length - (isRange ? 0 : second.length);
      marked = `${marked.slice(0, year.index)} ${marked.slice(year.index + length)}`;
    }
  }
  const words = plain(marked);
  const name = BARE.exec(words);
  if (name) out.bare = nameOf(name[1]);
  const months = mentions();
  const last = months.at(-1);
  if (!last) {
    // "2026" says a year; "Hotel 2026 Ltd" does not.
    const isYear = out.rest === "" || /\b(?:accounts|profit)\b/i.test(cell);
    if (words.includes("~") && (isYear || found.some((m) => m.financial)))
      claims.push({ long: null });
    return out;
  }
  if (found.some((m) => m.financial)) out.words ??= "longer";
  const fromDay = /\b(\d{1,2})(?:st|nd|rd|th)?\s*(?:-|to)\s*#/i.exec(words);
  const isMonth = /\bmonth\b(?! \d)/i.test(words);
  const weeks = WEEKS.exec(words);
  if (isLong(words) && END.test(words.replace(/\bto[\s-]date\b/i, " ")))
    claims.push({ long: first(last.year!, last.month) });
  else if (months.length > 1) claims.push(range(months[0], last));
  else if (fromDay && last.day !== null) claims.push(range({ ...last, day: +fromDay[1] }, last));
  else if (weeks && last.day !== null)
    claims.push(about(at(last, last.day - 7 * +weeks[1] + 1), last, "end"));
  else if (START.test(words) && !isMonth) claims.push({ start: last });
  else if (isMonth || (last.day === null && !END.test(words))) {
    const isWhole =
      last.day === null || last.day === 1 || last.day === lastDay(last.year!, last.month);
    claims.push(
      isWhole
        ? { month: first(last.year!, last.month), also: [], days: "whole", until: last }
        : endsOn(last),
    );
  } else if (END.test(words)) claims.push(endsOn(last));
  else claims.push({ date: last });
  return out;
}

/** The period a column heading names and nothing else ("Dec 2026 Budget" is not December). */
export function periodOfHeading(cell: string): Period | null {
  const { claims, rest, words } = readText(cell);
  if (rest !== "") return null;
  if (words || claims.some((c) => "long" in c)) return words ?? "longer";
  const [one] = claims;
  if (!one) return null;
  if ("month" in one) return { month: one.month, also: one.also, days: one.days };
  if (!("date" in one)) return null;
  // A spreadsheet keeps "Dec 2026" as 01/12/2026. Any other day is where something ends.
  const { day, month, year } = one.date;
  if (day === 1) return { month: first(year!, month), also: [], days: "whole" };
  const end = endsOn(one.date) as OneMonth;
  return { month: end.month, also: end.also, days: "end" };
}
/** "Budget YTD", "Full year": no month, whatever else it is. */
export const longerWords = (cell: string) => readText(cell).words;

/** When the report was made, not what it covers. */
const MADE =
  /\b(?:printed|prepared|exported|generated|created|produced|downloaded|extracted|compiled|issued|updated|saved|dated|run|report(?:ed)? (?:date|run|on)|date of report)\b/i;
/** A cell whose date stands in the next one. */
const LABEL =
  /:$|^(?:date )?(?:from|to)$|\b(?:ended|ending|as at|as of|to|from|month|period|year|for|date|starts?|ends?)$/i;

type Said = { text: string };
/** What the rows above the table say. `dates`: a last day of a month alone, which may be when it was printed. */
export type Titles = {
  months: (OneMonth & Said)[];
  longer: ({ long: string | null } & Said)[];
  dates: (OneMonth & Said)[];
  /** The cells that speak of a longer period. */
  signs: string[];
  /** A numbered period of a year, without a date. */
  isOnePeriod: boolean;
  year: number | null;
  bare: ({ month: number } & Said) | null;
};

export function readTitles(rows: string[][]): Titles {
  const claims: { claim: Claim; text: string }[] = [];
  const out: Titles = {
    months: [],
    longer: [],
    dates: [],
    signs: [],
    isOnePeriod: false,
    year: null,
    bare: null,
  };
  for (const row of rows) {
    // A merged title is there once for each of its columns.
    const cells = row.map((c) => c.trim()).filter((c, i, all) => c && c !== all[i - 1]);
    // 29/11/2026 | to | 26/12/2026
    for (let i = cells.length - 2; i > 0; i--)
      if (/^(?:to|until|through|[-\u2013])$/i.test(cells[i]) && /\d/.test(cells[i - 1]))
        cells.splice(i - 1, 3, cells.slice(i - 1, i + 2).join(" "));
    for (let i = 0; i < cells.length; i++) {
      let text = cells[i];
      const isLabel = !/\d/.test(text) && (LABEL.test(text) || MADE.test(text));
      if (isLabel && i + 1 < cells.length) text = `${text} ${cells[++i]}`;
      const read = readText(text);
      if (read.words) out.signs.push(text);
      if (MADE.test(text)) continue;
      claims.push(...read.claims.map((claim) => ({ claim, text })));
      out.year ??= read.year;
      if (read.bare) out.bare ??= { month: read.bare, text };
      if (ONE_PERIOD.test(text) && read.claims.every((c) => "long" in c && !c.long))
        out.isOnePeriod = true;
    }
  }
  // "From" and "To" on two rows or in two cells are one range.
  const start = claims.findIndex(({ claim }) => "start" in claim);
  if (start >= 0) {
    const { claim, text } = claims[start] as { claim: { start: Mention }; text: string };
    const ends = ({ claim: c }: { claim: Claim }) =>
      "date" in c || ("month" in c && c.days !== "whole");
    const end = claims.findIndex((c, i) => i > start && ends(c));
    const until = end < 0 ? null : (claims[end].claim as { date: Mention } | { until: Mention });
    const joined = until
      ? {
          claim: range(claim.start, "date" in until ? until.date : until.until),
          text: `${text}, ${claims[end].text}`,
        }
      : { claim: { long: null }, text };
    if (end >= 0) claims.splice(end, 1);
    claims.splice(start, 1, joined);
  }
  for (const { claim: c, text } of claims) {
    if ("month" in c) out.months.push({ ...c, text });
    else if ("long" in c) out.longer.push({ ...c, text });
    else if ("date" in c && c.date.day === lastDay(c.date.year!, c.date.month))
      out.dates.push({ ...(endsOn(c.date) as OneMonth), text });
  }
  return out;
}

// The verdict --------------------------------------------------------------------------

const means = (p: OneMonth, month: string) => p.month === month || p.also.includes(month);

export type Verdict =
  /** `month`: the month of a column of amounts without one, if the file or the person names it. */
  | { month: string | null; signs: string[] }
  | {
      refuse: "notOneMonth" | "onlyTotal" | "titleMonth" | "titleColumn";
      /** The words of the longer period, or the two months. */
      names: string[];
    };

export function periodVerdict({
  titles,
  columns,
  column,
  chosen,
}: {
  titles: Titles;
  /** The columns that name a month. None: one column of amounts, or debit and credit. */
  columns: (OneMonth & { name: string })[];
  /** The one column is called "This month", or only "Total". */
  column: "month" | "total" | null;
  chosen: string | null;
}): Verdict {
  const { longer, dates, bare, year } = titles;
  const tooLong = (): Verdict => ({
    refuse: "notOneMonth",
    names: [...new Set(longer.map((l) => l.text))],
  });
  const unclear = (list: (OneMonth & Said)[]) =>
    list.filter((m) => m.days !== "whole").map((m) => m.text);
  const signs = [...titles.signs, ...longer.map((l) => l.text), ...unclear(titles.months)];
  const said = (more: string[] = []) => [...new Set([...signs, ...more])];

  if (columns.length) {
    const months = [...new Set(columns.map((c) => c.month))];
    // "Year ended 31 December 2026" above "31 Dec 2026": where the year ends, not a month.
    const isYearEnd = (c: OneMonth) =>
      c.days === "end" && longer.some((l) => l.long?.slice(4) === c.month.slice(4));
    if (columns.every(isYearEnd)) return tooLong();
    if (
      months.length === 1 &&
      titles.months.length &&
      !titles.months.some((n) => means(n, months[0]))
    )
      return { refuse: "titleColumn", names: [titles.months[0].month, months[0]] };
    const isSettled = (c: OneMonth) =>
      titles.months.some((n) => n.days === "whole" && n.month === c.month);
    const open = columns.filter((c) => !isSettled(c)).map((c) => ({ ...c, text: c.name }));
    return { month: null, signs: said(unclear(open)) };
  }

  const of = year ?? (chosen ? +chosen.slice(0, 4) : null);
  const named =
    titles.months.length || !bare || !of
      ? titles.months
      : [{ month: first(of, bare.month), also: [], days: "whole" as const, text: bare.text }];
  const isNamed = named.length > 0 || bare !== null || titles.isOnePeriod || column === "month";
  if (!isNamed && longer.length) return tooLong();
  if (!isNamed && !dates.length && column === "total") return { refuse: "onlyTotal", names: [] };
  if (named.length && chosen && !named.some((n) => means(n, chosen)))
    return { refuse: "titleMonth", names: [named[0].month, chosen] };
  const could = named.length ? named : dates;
  const months = [...new Set(could.map((n) => n.month))];
  const month = chosen ?? (months.length === 1 ? months[0] : null);
  const used = could.filter((n) => month !== null && means(n, month));
  return {
    month,
    signs: said(named.length > 1 && months.length > 1 ? named.map((n) => n.text) : unclear(used)),
  };
}
