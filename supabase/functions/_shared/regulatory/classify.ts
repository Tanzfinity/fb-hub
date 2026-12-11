// Regulatory Intelligence: rules classifier (spec §7, §8: "Automatic classification", free, no AI).
// Source configuration comes first; keyword rules (the table below) only add to it. Nations are
// never guessed: a nation named in the title, else the legislation's stated extent, else the
// source's own nations.
// Pure. The Edge Function cannot import the app, so CATEGORY_AREAS mirrors
// src/modules/regulatory/categories.ts (a test keeps the two equal).

export type RegCategory =
  | "food_safety"
  | "health_safety"
  | "fire_safety"
  | "employment"
  | "licensing"
  | "environment"
  | "data_protection"
  | "accessibility"
  | "consumer"
  | "industry_guidance"
  | "other";
export type Nation = "england" | "wales" | "scotland" | "northern_ireland";
export type DocType = "legislation" | "guidance" | "standard" | "announcement";
/** The app's nav area keys (spec §9). */
export type AreaKey =
  | "operations"
  | "fnb"
  | "rooms"
  | "spa"
  | "people"
  | "finance"
  | "safety"
  | "maintenance"
  | "guests"
  | "marketing";
/** public.departments.kind values (spec §9), without "other". */
export type DeptKind =
  | "kitchen"
  | "foh"
  | "bar"
  | "housekeeping"
  | "events"
  | "maintenance"
  | "management"
  | "reception";

export type ClassifyInput = {
  title: string;
  summary: string | null;
  authority: string;
  sourceCategories: string[];
  sourceNations: string[];
  govukDocumentType?: string;
  legislationType?: string;
  /** The legislation's own stated extent, when the document gives one. */
  extent?: Nation[] | null;
};

export type Classification = {
  docType: DocType;
  categories: RegCategory[];
  areas: AreaKey[];
  departmentKinds: DeptKind[];
  nations: Nation[];
};

const CATEGORIES: readonly RegCategory[] = [
  "food_safety",
  "health_safety",
  "fire_safety",
  "employment",
  "licensing",
  "environment",
  "data_protection",
  "accessibility",
  "consumer",
  "industry_guidance",
  "other",
];
const NATIONS: readonly Nation[] = ["england", "wales", "scotland", "northern_ireland"];

/** Mirrors categoryAreas in src/modules/regulatory/categories.ts. */
export const CATEGORY_AREAS: Record<RegCategory, readonly AreaKey[]> = {
  food_safety: ["fnb", "safety"],
  health_safety: ["safety", "operations"],
  fire_safety: ["safety", "maintenance"],
  employment: ["people"],
  licensing: ["fnb", "operations"],
  environment: ["operations", "maintenance"],
  data_protection: ["people", "operations"],
  accessibility: ["rooms", "operations"],
  consumer: ["fnb", "finance"],
  industry_guidance: ["operations"],
  other: ["operations"],
};

const CATEGORY_KINDS: Record<RegCategory, readonly DeptKind[]> = {
  food_safety: ["kitchen", "foh", "bar"],
  health_safety: ["management"],
  fire_safety: ["maintenance", "management"],
  employment: ["management"],
  licensing: ["bar", "foh", "management"],
  environment: ["maintenance", "kitchen"],
  data_protection: ["management", "reception"],
  accessibility: ["reception", "foh"],
  consumer: ["foh", "reception"],
  industry_guidance: [],
  other: [],
};

/** Keyword rules: a match adds the category (and any extra department kinds). */
const RULES: { re: RegExp; category: RegCategory; kinds?: DeptKind[] }[] = [
  {
    re: /\ballergen|\bfood (hygiene|safety|business|information|labelling|standards(?! agency| scotland)|law)|\bhaccp\b|hygiene rating|listeria|e\. ?coli|natasha/i,
    category: "food_safety",
  },
  {
    re: /\bfire (safety|risk|door|alarm)|evacuation|fire precautions/i,
    category: "fire_safety",
  },
  {
    re: /health and safety|\briddor\b|\bcoshh\b|legionella|manual handling|workplace (safety|injur)/i,
    category: "health_safety",
    kinds: ["housekeeping", "maintenance"],
  },
  {
    re: /minimum wage|living wage|holiday pay|right to work|\btipping\b|\b(allocation|distribution) of tips\b|\btips? (act|law|policy|code|regulations?|order|bill)\b|\btronc\b|working time|sick pay|redundan|employment (law|tribunal|rights)|flexible working|zero[- ]hours/i,
    category: "employment",
  },
  {
    re: /licen[cs](e|ing)|\balcohol\b|late night|pavement|tables and chairs|gambling machine|regulated entertainment/i,
    category: "licensing",
  },
  {
    re: /\bwaste\b|recycling|packaging|emissions|grease|fats, oils|trade effluent|environmental permit/i,
    category: "environment",
    kinds: ["housekeeping"],
  },
  {
    re: /data protection|\bu?k? ?gdpr\b|personal data|\bcctv\b|cookies|privacy notice/i,
    category: "data_protection",
  },
  {
    re: /accessib|disabilit|\bdisabled\b|equality act|reasonable adjustment/i,
    category: "accessibility",
  },
  {
    re: /consumer|price (display|marking)|drip pricing|trading standards|calorie|unfair (terms|practices)/i,
    category: "consumer",
  },
];

const ANNOUNCEMENT_TYPES = new Set([
  "news_story",
  "press_release",
  "speech",
  "announcement",
  "correspondence",
  "government_response",
  "written_statement",
  "oral_statement",
  "fatality_notice",
]);

function docTypeOf(input: ClassifyInput): DocType {
  if (input.legislationType) return "legislation";
  const t = input.govukDocumentType;
  if (t && ANNOUNCEMENT_TYPES.has(t)) return "announcement";
  if (t === "statutory_instrument") return "legislation";
  return "guidance";
}

/** legislation.gov.uk's type code in an address (uksi, ukpga, ssi, wsi, nisr, asp, …). */
export function legislationTypeOf(url: string): string | undefined {
  const m = /^https:\/\/www\.legislation\.gov\.uk\/([a-z]+)\/\d{4}\//.exec(url);
  return m?.[1];
}

const add = <T>(list: T[], values: readonly T[]) => {
  for (const v of values) if (!list.includes(v)) list.push(v);
};

/** Whether a title or summary matches any keyword rule (used to keep feeds relevant). */
export function matchesKeywordRule(text: string): boolean {
  return RULES.some((rule) => rule.re.test(text));
}

// GOV.UK prefixes its feed titles with the document type: these kinds are about the regulator
// itself (accounts, statistics, board papers), not duties for a hospitality business
const NOISE_PREFIX =
  /^(corporate report|accredited official statistics|official statistics|national statistics|transparency data|foi release|research|independent report|correspondence|statistical data set|impact assessment):/i;

/** Whether a feed title names a document about the regulator itself rather than guidance. */
export function isNoiseTitle(title: string): boolean {
  return NOISE_PREFIX.test(title.trim());
}

// GOV.UK prefixes that mark a document a business may have to follow (guidance, policy, forms,
// consultations). Only these may pass on a keyword in their summary: news stories, enforcement
// cases and reports often mention a keyword there without being about a duty (live, 11/12/2026).
const GUIDANCE_PREFIX =
  /^(guidance|statutory guidance|detailed guide|policy paper|form|notice|regulation|open consultation|consultation outcome):/i;

/**
 * Whether a feed entry is worth recording: not about the regulator itself, and a keyword rule
 * matches its title, or its summary when GOV.UK labels it as guidance.
 */
export function isRelevantEntry(title: string, summary: string | null): boolean {
  if (isNoiseTitle(title)) return false;
  if (matchesKeywordRule(title)) return true;
  return GUIDANCE_PREFIX.test(title.trim()) && !!summary && matchesKeywordRule(summary);
}

const TITLE_NATION: [RegExp, Nation][] = [
  [/\bengland\b/i, "england"],
  [/\bwales\b/i, "wales"],
  [/\bscotland\b/i, "scotland"],
  [/\bnorthern ireland\b/i, "northern_ireland"],
];

/**
 * Nations named in a bracket of the title, as in "(England)" or "(England and Wales)". A law's
 * stated extent is where it forms part of the law, which is often wider than where it applies.
 */
function titleNations(title: string): Nation[] {
  const named = new Set<Nation>();
  for (const [, inner] of title.matchAll(/\(([^()]*)\)/g)) {
    if (!/^(?:\s*(?:england|wales|scotland|northern ireland)\s*(?:,|and)?)+$/i.test(inner))
      continue;
    for (const [re, n] of TITLE_NATION) if (re.test(inner)) named.add(n);
  }
  return NATIONS.filter((n) => named.has(n));
}

export function classify(input: ClassifyInput): Classification {
  const categories: RegCategory[] = [];
  const kinds: DeptKind[] = [];
  add(
    categories,
    input.sourceCategories.filter((c): c is RegCategory =>
      (CATEGORIES as readonly string[]).includes(c),
    ),
  );
  const text = `${input.title}\n${input.summary ?? ""}`;
  const extraKinds: DeptKind[] = [];
  for (const rule of RULES) {
    if (!rule.re.test(text)) continue;
    add(categories, [rule.category]);
    if (rule.kinds) add(extraKinds, rule.kinds);
  }
  if (!categories.length) categories.push("other");

  const areas: AreaKey[] = [];
  for (const c of categories) {
    add(areas, CATEGORY_AREAS[c]);
    add(kinds, CATEGORY_KINDS[c]);
  }
  add(kinds, extraKinds);

  const named = titleNations(input.title);
  const nations: Nation[] = named.length
    ? named
    : input.extent?.length
      ? NATIONS.filter((n) => input.extent!.includes(n))
      : NATIONS.filter((n) => input.sourceNations.includes(n));

  return { docType: docTypeOf(input), categories, areas, departmentKinds: kinds, nations };
}
