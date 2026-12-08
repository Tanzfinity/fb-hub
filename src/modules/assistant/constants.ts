/**
 * The assistant's pure helpers (no database, no AI service), so they can be unit-tested:
 * the allergen safety check, the Copilot's topic detection and picking the part of an SOP
 * that answers a question.
 */

export const MODES = ["practice", "live"] as const;
export type Mode = (typeof MODES)[number];

export const AUTOMATION_LEVELS = ["suggest", "draft", "routine"] as const;
export type AutomationLevel = (typeof AUTOMATION_LEVELS)[number];

export const OUTCOMES = [
  "pending",
  "answered",
  "no_source",
  "safety",
  "declined",
  "error",
] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const DEFAULT_SETTINGS = {
  mode: "practice" as Mode,
  automation_level: "draft" as AutomationLevel,
  monthly_limit: 300,
};

export const MAX_QUESTION = 500;

/** A question passed in a link (`?q=`): trimmed and cut to MAX_QUESTION; anything else is ignored. */
export function linkedQuestion(q: string | string[] | undefined): string | undefined {
  if (typeof q !== "string") return undefined;
  const text = q.trim().slice(0, MAX_QUESTION);
  return text || undefined;
}
/** Suggested tasks per answer. */
export const MAX_SUGGESTIONS = 3;

export type Source = {
  title: string;
  href: string;
  /** AI Core citation id, e.g. "S1". */ id?: string;
};
export type Suggestion = {
  /** Stable key so the same suggestion is not created twice. */
  key: string;
  title: string;
  detail: string | null;
  /** Set when the assistant created the task itself (routine level). */
  taskId?: string | null;
};

export type AnswerSection = { heading: string | null; lines: string[]; href?: string | null };

/** What an answer screen shows. Text is already translated. */
export type Answer = {
  kind: "sop" | "copilot";
  outcome: Exclude<Outcome, "pending">;
  mode: Mode;
  paragraphs: string[];
  sections: AnswerSection[];
  sources: Source[];
  suggestions: Suggestion[];
  automation: AutomationLevel;
  /** AI Core answers: labelled statements citing source ids (see src/core/ai). */
  statements?: { text: string; label: string; sources: string[] }[];
  /** True when a live model failed and practice mode answered instead. */
  fallback?: boolean;
};

// The 14 UK allergens and common ways of asking about them.
const ALLERGEN_WORDS =
  /\b(allerg\w*|anaphyla\w*|coeliac|celiac|gluten\w*|wheat|nuts?|peanuts?|tree ?nuts?|almonds?|cashews?|walnuts?|hazelnuts?|sesame|lactose|dairy|milk|eggs?|fish|shellfish|crustaceans?|prawns?|molluscs?|mussels?|soya?|lupin|celery|mustard|sulphites?|sulfites?|intoleran\w*|vegan)\b/i;
// Questions asking whether something is safe or suitable for someone.
const SUITABILITY_WORDS =
  /\b(safe|suitable|ok|okay|fine|free|contains?|containing|have|eat|serve|give|any|is there|are there|does|do)\b/i;

/**
 * True when a question asks whether food is safe or suitable for someone with an allergy
 * or intolerance. Those questions are never answered by the assistant: the person is sent
 * to the approved allergen information and a manager or the chef.
 */
export function isAllergenSafetyQuestion(question: string): boolean {
  const q = question.toLowerCase();
  if (!ALLERGEN_WORDS.test(q)) return false;
  // Asking how the allergen procedure works is fine ("how do I record an allergy?").
  if (/\b(how do (i|we)|procedure|process|sop|record|log|training|steps?)\b/.test(q)) {
    return /\b(safe|suitable)\b/.test(q);
  }
  return SUITABILITY_WORDS.test(q);
}

/**
 * The Copilot's narrower check: managers ask about stock of milk or fish, so only questions
 * that mention safety, suitability or an allergy itself are stopped.
 */
export function isCopilotAllergenQuestion(question: string): boolean {
  const q = question.toLowerCase();
  return (
    /\b(allerg\w*|intoleran\w*|coeliac|celiac|anaphyla\w*|[a-z]+-free|free from)\b/.test(q) ||
    (ALLERGEN_WORDS.test(q) && /\b(safe|suitable)\b/.test(q))
  );
}

export const COPILOT_TOPICS = ["attention", "tasks", "events", "stock", "shifts"] as const;
export type CopilotTopic = (typeof COPILOT_TOPICS)[number];

const TOPIC_WORDS: Record<CopilotTopic, RegExp> = {
  attention:
    /\b(attention|priorit\w*|urgent|overdue|late|missed|problem\w*|issues?|wrong|today|now|focus|first|action centre|checks?|temperatures?|food safety)\b/i,
  tasks: /\b(tasks?|to ?do|jobs?|my work|assigned)\b/i,
  events:
    /\b(events?|functions?|weddings?|party|parties|bookings?|banquet\w*|guests?|final numbers)\b/i,
  stock: /\b(stock|order\w*|reorder|low|run(ning)? out|suppliers?|deliver\w*|stocktakes?)\b/i,
  shifts: /\b(rota|shifts?|working|on duty|who'?s on|cover|staff(ing)?|open shifts?|clock\w*)\b/i,
};

/** The topics a Copilot question is about; a vague question gets the attention summary. */
export function detectTopics(question: string): CopilotTopic[] {
  const found = COPILOT_TOPICS.filter((t) => TOPIC_WORDS[t].test(question));
  return found.length ? found : ["attention"];
}

const STOP = new Set(
  "a an and are as at be by can do does for from how i if in is it me my of on or our should so the then there this to we what when where which who why will with you your".split(
    " ",
  ),
);

/** Lower-case word stems (first five letters) of the meaningful words in a text. */
export function keywords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP.has(w))
      .map((w) => w.slice(0, 5)),
  );
}

/** Removes Markdown markers from one line of an SOP. */
export function plainLine(line: string): string {
  return line
    .replace(/^\s*#+\s*/, "")
    .replace(/^\s*[-*]\s+/, "")
    .replace(/^\s*\d+[.)]\s+/, "")
    .replace(/\*\*|__|`/g, "")
    .trim();
}

type Section = { heading: string | null; lines: string[] };

function sections(body: string): Section[] {
  const out: Section[] = [];
  let cur: Section = { heading: null, lines: [] };
  for (const raw of body.split(/\r?\n/)) {
    if (/^\s*#+\s+/.test(raw)) {
      if (cur.heading || cur.lines.length) out.push(cur);
      cur = { heading: plainLine(raw), lines: [] };
    } else if (raw.trim()) {
      cur.lines.push(plainLine(raw));
    }
  }
  if (cur.heading || cur.lines.length) out.push(cur);
  return out;
}

/**
 * The part of an SOP that best matches the question: the section sharing the most words
 * with it (the first section when nothing matches), at most `maxLines` lines.
 */
export function pickExcerpt(
  body: string,
  question: string,
  maxLines = 10,
): { heading: string | null; steps: string[] } {
  const all = sections(body).filter((s) => s.lines.length);
  if (!all.length) return { heading: null, steps: [] };
  const words = keywords(question);
  let best = all[0];
  let bestScore = -1;
  for (const s of all) {
    const k = keywords(`${s.heading ?? ""} ${s.lines.join(" ")}`);
    let score = 0;
    for (const w of words) if (k.has(w)) score += 1;
    if (score > bestScore) {
      best = s;
      bestScore = score;
    }
  }
  return { heading: best.heading, steps: best.lines.slice(0, maxLines) };
}

/** Cuts text to a length without breaking a word. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
