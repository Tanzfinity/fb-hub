/**
 * What a letter holds, and the list the page asks for in a contract. The items follow GOV.UK's
 * written statement of employment particulars (read 29/12/2026). An empty item is only pointed
 * out; it never stops anybody. Pure.
 */
export const WRITTEN_STATEMENT_URL =
  "https://www.gov.uk/employment-contracts-and-conditions/written-statement-of-employment-particulars";

export const LETTER_KINDS = ["contract", "change", "offer", "other"] as const;
export type LetterKind = (typeof LETTER_KINDS)[number];

export type LetterItem = { key: string; label: string; value: string };
export type LetterSection = { heading: string; text: string };
export type LetterContent = {
  title: string;
  employer: string;
  employer_address: string;
  items: LetterItem[];
  sections: LetterSection[];
};

/** `day_one`: the main document or one beside it, on the first day. `two_months`: the wider statement. */
export type ItemWhen = "main" | "day_one" | "two_months" | "abroad";
type ItemSpec = { key: string; label: string; hint: string; when: ItemWhen; long?: true };

export const CONTRACT_ITEMS: readonly ItemSpec[] = [
  { key: "job", label: "Job", hint: "The job title or what the work is", when: "main" },
  { key: "first_day", label: "First day", hint: "For example 05/01/2027", when: "main" },
  {
    key: "earlier_job",
    label: "Earlier job that counts",
    hint: "The date an earlier job started, if it counts towards their time with you. If not, write “None”",
    when: "main",
  },
  { key: "pay", label: "Pay", hint: "How much, and how often it is paid", when: "main" },
  {
    key: "hours",
    label: "Hours and days",
    hint: "Hours and days of work, if and how they can change, and any Sundays, nights or overtime",
    when: "main",
    long: true,
  },
  {
    key: "holiday",
    label: "Holiday",
    hint: "How much, and whether it includes public holidays",
    when: "main",
  },
  {
    key: "place",
    label: "Place of work",
    hint: "Where, and whether they may have to move or work in other places",
    when: "main",
  },
  {
    key: "length",
    label: "How long the job lasts",
    hint: "“Permanent”, or the end date of a fixed-term job",
    when: "main",
  },
  {
    key: "probation",
    label: "Probation",
    hint: "How long it is and its conditions. If there is none, write “None”",
    when: "main",
  },
  {
    key: "benefits",
    label: "Benefits",
    hint: "Any others, such as meals on shift. If there are none, write “None”",
    when: "main",
  },
  {
    key: "training",
    label: "Training they must do",
    hint: "What it is, and whether you pay for it",
    when: "main",
  },
  {
    key: "sick_pay",
    label: "Sick pay",
    hint: "What they get and what to do when they are ill",
    when: "day_one",
    long: true,
  },
  {
    key: "other_leave",
    label: "Other paid leave",
    hint: "For example maternity and paternity leave",
    when: "day_one",
  },
  { key: "notice", label: "Notice", hint: "From you and from them", when: "day_one" },
  { key: "pension", label: "Pension", hint: "The pension scheme", when: "two_months" },
  {
    key: "agreements",
    label: "Collective agreements",
    hint: "Agreements with a trade union that apply. If there are none, write “None”",
    when: "two_months",
  },
  {
    key: "more_training",
    label: "Other training",
    hint: "Training you offer that they don't have to do",
    when: "two_months",
  },
  {
    key: "procedures",
    label: "Disciplinary and grievance",
    hint: "Where to read how these work",
    when: "two_months",
  },
  {
    key: "abroad",
    label: "Work outside the UK",
    hint: "Only if it is for more than a month: how long, the currency, extra pay and the return",
    when: "abroad",
  },
];

/** The items a kind of letter asks for. Only a contract has the whole list. */
export function itemsFor(kind: LetterKind): readonly ItemSpec[] {
  if (kind === "contract") return CONTRACT_ITEMS;
  if (kind === "offer")
    return CONTRACT_ITEMS.filter((i) =>
      ["job", "first_day", "pay", "hours", "place"].includes(i.key),
    );
  return [];
}

const filled = (content: Pick<LetterContent, "items">, key: string) =>
  content.items.some((i) => i.key === key && i.value.trim() !== "");

/** Labels of what a contract should still say, by when it is due. Work abroad is never "missing". */
export function stillEmpty(kind: LetterKind, content: LetterContent) {
  const of = (when: ItemWhen) =>
    kind === "contract"
      ? CONTRACT_ITEMS.filter((i) => i.when === when && !filled(content, i.key)).map((i) => i.label)
      : [];
  return {
    main: [
      ...(kind === "contract" && !content.employer_address.trim() ? ["Employer's address"] : []),
      ...of("main"),
    ],
    dayOne: of("day_one"),
    twoMonths: of("two_months"),
  };
}

/** The words a new letter starts with. A starting point for a solicitor, never advice. */
export function startingContent(
  kind: LetterKind,
  known: { employer: string; address?: string; job?: string | null; firstDay?: string | null },
): LetterContent {
  const base = { employer: known.employer, employer_address: known.address ?? "" };
  const value = (key: string) =>
    key === "job" ? (known.job ?? "") : key === "first_day" ? (known.firstDay ?? "") : "";
  const items = itemsFor(kind).map((i) => ({ key: i.key, label: i.label, value: value(i.key) }));
  if (kind === "contract")
    return {
      ...base,
      title: "Contract of employment",
      items,
      sections: [
        {
          heading: "This contract",
          text: "This is the agreement between you and your employer about your job. The list of your terms is part of it.",
        },
        {
          heading: "If something changes",
          text: "We talk to you before we change your terms, and we give you the change in writing.",
        },
        {
          heading: "Our policies",
          text: "Our policies tell you how we do things. They are not part of this contract, and we can bring them up to date.",
        },
      ],
    };
  if (kind === "change")
    return {
      ...base,
      title: "Change to your contract",
      items,
      sections: [
        { heading: "What changes", text: "" },
        { heading: "From when", text: "" },
        {
          heading: "What stays the same",
          text: "Everything else in your contract stays as it is.",
        },
      ],
    };
  if (kind === "offer")
    return {
      ...base,
      title: "Offer of a job",
      items,
      sections: [{ heading: "", text: "We are pleased to offer you this job." }],
    };
  return { ...base, title: "", items, sections: [{ heading: "", text: "" }] };
}

/** Facts of one person: they never go into a template, which everybody who writes letters can open. */
const OWN_FACTS: ReadonlySet<string> = new Set(["first_day", "earlier_job", "pay"]);

export function templateContent(content: LetterContent): LetterContent {
  return {
    ...content,
    items: content.items.map((i) => (OWN_FACTS.has(i.key) ? { ...i, value: "" } : i)),
  };
}

/** A template's (or an older letter's) words for a person: the list this kind asks for, with what is known filled in. */
export function forPerson(
  kind: LetterKind,
  content: LetterContent,
  known: { job?: string | null; firstDay?: string | null },
): LetterContent {
  const own: Record<string, string | null | undefined> = {
    job: known.job,
    first_day: known.firstDay,
  };
  const has = new Map(content.items.map((i) => [i.key, i.value]));
  return {
    ...content,
    items: itemsFor(kind).map((i) => ({
      key: i.key,
      label: i.label,
      value: has.get(i.key) || own[i.key] || "",
    })),
  };
}

/** The form's fields, back into content. Sections with neither heading nor words are dropped by the database. */
export function contentFromForm(kind: LetterKind, fd: FormData): LetterContent {
  const text = (name: string) => String(fd.get(name) ?? "").trim();
  const headings = fd.getAll("heading").map(String);
  const texts = fd.getAll("text").map(String);
  return {
    title: text("title"),
    employer: text("employer"),
    employer_address: text("employerAddress"),
    items: itemsFor(kind).map((i) => ({
      key: i.key,
      label: i.label,
      value: text(`item_${i.key}`),
    })),
    sections: headings.map((h, i) => ({ heading: h.trim(), text: (texts[i] ?? "").trim() })),
  };
}
