export const AUDIT_CATEGORIES = [
  "brand_standards",
  "food_hygiene",
  "health_safety",
  "bar_cellar",
  "housekeeping",
  "people",
  "other",
] as const;
export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

export const AUDIT_FREQUENCIES = ["none", "weekly", "fortnightly", "monthly", "quarterly"] as const;
export type AuditFrequency = (typeof AUDIT_FREQUENCIES)[number];

export const ANSWER_RESULTS = ["pass", "fail", "na"] as const;
export type AnswerResult = (typeof ANSWER_RESULTS)[number];

export const RUN_STATUSES = ["in_progress", "submitted", "approved", "cancelled"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const ACTION_STATUSES = ["open", "done", "cancelled"] as const;
export type ActionStatus = (typeof ACTION_STATUSES)[number];

export const RUN_STATUS_TONE = {
  in_progress: "info",
  submitted: "warning",
  approved: "success",
  cancelled: "neutral",
} as const;

export const ACTION_STATUS_TONE = {
  open: "warning",
  done: "success",
  cancelled: "neutral",
} as const;

export const MAX_QUESTIONS = 200;

export type QuestionDraft = {
  section: string;
  label: string;
  guidance?: string | null;
  weight: number;
  critical: boolean;
  photo_on_fail: boolean;
};

export type ScoredAnswer = { result: AnswerResult; weight: number; critical: boolean };

/**
 * Score as the database works it out: passes ÷ (passes + fails), by weight, with
 * not-applicable points left out. A failed critical point fails the audit whatever
 * the score. Used for the running score while an audit is in progress.
 */
export function scoreAudit(answers: ScoredAnswer[], passMark: number) {
  let possible = 0;
  let scored = 0;
  let criticalFailed = false;
  for (const a of answers) {
    if (a.result === "na") continue;
    possible += a.weight;
    if (a.result === "pass") scored += a.weight;
    else if (a.critical) criticalFailed = true;
  }
  const pct = possible === 0 ? null : Math.round((10000 * scored) / possible) / 100;
  return {
    possible,
    scored,
    pct,
    criticalFailed,
    passed: pct !== null && pct >= passMark && !criticalFailed,
  };
}

/** Photos live in the person's own folder: {organisation_id}/{user_id}/{uuid}.jpg */
export function isOwnPhotoPath(path: string, organisationId: string, userId: string) {
  const prefix = `${organisationId}/${userId}/`;
  return path.startsWith(prefix) && /^[0-9a-f-]{36}\.jpg$/.test(path.slice(prefix.length));
}

/** Groups questions by section, keeping the order they were written in. */
export function groupBySection<T extends { section: string }>(items: T[]) {
  const groups: { section: string; items: T[] }[] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last && last.section === item.section) last.items.push(item);
    else groups.push({ section: item.section, items: [item] });
  }
  return groups;
}

const q = (
  section: string,
  label: string,
  weight: number,
  extra: Partial<Pick<QuestionDraft, "critical" | "photo_on_fail" | "guidance">> = {},
): QuestionDraft => ({
  section,
  label,
  weight,
  critical: extra.critical ?? false,
  photo_on_fail: extra.photo_on_fail ?? false,
  guidance: extra.guidance ?? null,
});

/**
 * Example templates a manager can start from and change. They are general good
 * practice written for this product, not an official inspection checklist.
 */
export const EXAMPLE_TEMPLATES: Record<
  "food_hygiene" | "front_of_house" | "bar_cellar" | "people",
  {
    name: string;
    description: string;
    category: AuditCategory;
    passMark: number;
    frequency: AuditFrequency;
    questions: QuestionDraft[];
  }
> = {
  food_hygiene: {
    name: "Practice food hygiene inspection",
    description:
      "A monthly walk-round grouped like the three areas a food hygiene inspector looks at. A practice score does not predict an official rating.",
    category: "food_hygiene",
    passMark: 80,
    frequency: "monthly",
    questions: [
      q("Handling food hygienically", "Raw and ready-to-eat foods are stored apart", 3, {
        critical: true,
      }),
      q("Handling food hygienically", "Fridges and chilled displays are at 8°C or below", 3, {
        critical: true,
        guidance: "Check the probe or display reading. 5°C or below is good practice.",
      }),
      q("Handling food hygienically", "Hot food on display is held at 63°C or above", 2),
      q("Handling food hygienically", "Food is labelled and nothing is past its use-by date", 3, {
        critical: true,
        photo_on_fail: true,
      }),
      q(
        "Handling food hygienically",
        "Staff wash their hands at the right times and wear clean clothing",
        2,
      ),
      q(
        "Handling food hygienically",
        "Separate boards and utensils are used for raw and ready-to-eat food",
        2,
      ),
      q("Condition of the premises", "Hand-wash basins have hot water, soap and paper towels", 3, {
        critical: true,
        photo_on_fail: true,
      }),
      q(
        "Condition of the premises",
        "Floors, walls and work surfaces are clean and in good repair",
        2,
        {
          photo_on_fail: true,
        },
      ),
      q("Condition of the premises", "No signs of pests", 3, {
        critical: true,
        photo_on_fail: true,
      }),
      q("Condition of the premises", "Bins are lidded and emptied", 1),
      q("Condition of the premises", "Cleaning chemicals are stored away from food", 2),
      q("Managing food safety", "Temperature and cleaning records are complete and up to date", 3),
      q(
        "Managing food safety",
        "The food safety management system is in place and has been reviewed",
        2,
        {
          guidance: "For example Safer Food, Better Business or your own HACCP plan.",
        },
      ),
      q("Managing food safety", "Staff training records are available", 2),
      q(
        "Managing food safety",
        "Allergen information for every dish is up to date and staff know where to find it",
        3,
        {
          critical: true,
        },
      ),
      q("Managing food safety", "Deliveries are checked and recorded", 1),
    ],
  },
  front_of_house: {
    name: "Front-of-house walk-round",
    description: "A weekly check of how the business looks and feels to guests.",
    category: "brand_standards",
    passMark: 85,
    frequency: "weekly",
    questions: [
      q("Arrival", "Entrance and outside area are clean and welcoming", 2, { photo_on_fail: true }),
      q("Arrival", "Signs and menus are clean and up to date", 1),
      q("Arrival", "Guests are greeted promptly", 2),
      q("Dining area", "Tables are clean and laid correctly", 2),
      q("Dining area", "Lighting, music and temperature are right for the time of day", 1),
      q("Dining area", "Toilets are clean and stocked", 2, { photo_on_fail: true }),
      q("Service", "Staff are in clean uniform", 1),
      q("Service", "Staff know today's specials and how to answer an allergen question", 2),
      q("Service", "The till and payment area is tidy", 1),
    ],
  },
  bar_cellar: {
    name: "Bar and cellar check",
    description: "A monthly check of the bar and cellar.",
    category: "bar_cellar",
    passMark: 80,
    frequency: "monthly",
    questions: [
      q("Bar", "Glass washer is clean and working", 2),
      q("Bar", "Back bar is clean and stocked", 1),
      q("Bar", "Ice machine and scoop are clean and the scoop is kept out of the ice", 3, {
        critical: true,
      }),
      q("Bar", "Beer lines are cleaned on schedule and recorded", 2),
      q(
        "Bar",
        "The age-check policy (for example Challenge 25) is on display and refusals are recorded",
        2,
      ),
      q("Cellar", "Cellar is clean, dry and tidy", 2, { photo_on_fail: true }),
      q("Cellar", "Cellar temperature is recorded", 1),
      q("Cellar", "Gas cylinders are secured upright", 3, { critical: true, photo_on_fail: true }),
      q("Cellar", "Stock is rotated (first in, first out)", 1),
    ],
  },
  people: {
    name: "HR check",
    description:
      "Every 3 months: are the papers, pay, rest and policies for staff in order? General questions, not legal advice. Don't write anybody's name in the notes.",
    category: "people",
    passMark: 90,
    frequency: "quarterly",
    questions: [
      q(
        "Starting work",
        "Everyone's right to work was checked before their first day, and the check is on file",
        3,
        {
          critical: true,
          guidance:
            "Look at five people who started this year. Source: www.gov.uk/check-job-applicant-right-to-work",
        },
      ),
      q(
        "Starting work",
        "Everyone has a written statement of their main terms, given on or before the first day",
        3,
        {
          critical: true,
          guidance:
            "The rest of the statement can follow within 2 months. Source: www.gov.uk/employment-contracts-and-conditions",
        },
      ),
      q(
        "Starting work",
        "Changes to pay, hours or place of work were confirmed in writing within one month",
        2,
        { guidance: "Source: www.gov.uk/employment-contracts-and-conditions" },
      ),
      q(
        "Starting work",
        "New workers got the statement of trade union rights with their written terms (from 01/01/2027)",
        2,
        {
          guidance:
            "Source: www.gov.uk/government/publications/informing-workers-of-their-right-to-join-a-union-guidance",
        },
      ),
      q(
        "Starting work",
        "Everybody else got the statement of trade union rights this year, by 5 April",
        2,
        {
          guidance:
            "Source: www.gov.uk/government/publications/informing-workers-of-their-right-to-join-a-union-guidance",
        },
      ),
      q(
        "Pay",
        "Every worker gets a payslip on or before payday, with the hours when pay depends on them",
        2,
        { guidance: "Source: www.gov.uk/payslips" },
      ),
      q(
        "Pay",
        "Nobody was paid below the minimum wage once unpaid time and deductions are counted",
        3,
        {
          critical: true,
          guidance:
            "Look at uniforms, till shortages, training and staying late. Source: www.gov.uk/national-minimum-wage",
        },
      ),
      q("Pay", "Staff who qualify are in a workplace pension", 2, {
        guidance: "Source: www.gov.uk/workplace-pensions-employers",
      }),
      q("Tips", "Tips are paid in full by the end of the month after the customer paid", 3, {
        critical: true,
        guidance:
          "Source: www.gov.uk/government/publications/fair-and-transparent-distribution-of-tips-revised-statutory-code-of-practice",
      }),
      q(
        "Tips",
        "There is a written tips policy, staff were asked about it, and it was looked at in the last 3 years",
        2,
        {
          guidance:
            "Source: www.gov.uk/government/publications/fair-and-transparent-distribution-of-tips-revised-statutory-code-of-practice",
        },
      ),
      q("Tips", "The record of tips and shares goes back 3 years", 2, {
        guidance:
          "Source: www.gov.uk/government/publications/fair-and-transparent-distribution-of-tips-revised-statutory-code-of-practice",
      }),
      q(
        "Time and rest",
        "Nobody works more than 48 hours a week on average without agreeing to it in writing",
        2,
        {
          guidance:
            "The average is normally over 17 weeks. Source: www.gov.uk/maximum-weekly-working-hours",
        },
      ),
      q("Time and rest", "People who work more than 6 hours get a 20-minute break", 2, {
        guidance: "Source: www.gov.uk/rest-breaks-work",
      }),
      q(
        "Time and rest",
        "There are 11 hours between the end of one working day and the next start",
        2,
        {
          guidance:
            "Some exceptions exist, with other rest instead. Source: www.gov.uk/rest-breaks-work",
        },
      ),
      q("Time and rest", "Under-18s work no more than 8 hours a day and 40 hours a week", 3, {
        critical: true,
        guidance: "Source: www.gov.uk/maximum-weekly-working-hours/young-workers-under-18",
      }),
      q(
        "Holiday",
        "Everyone gets at least 5.6 weeks' paid holiday a year, or their share of it",
        2,
        { guidance: "Source: www.gov.uk/holiday-entitlement-rights" },
      ),
      q("Holiday", "Holiday records are kept for 6 years", 2, {
        guidance: "Source: www.legislation.gov.uk/uksi/1998/1833/regulation/16B",
      }),
      q(
        "Fair treatment",
        "We wrote down where sexual harassment could happen here, guests included, and what we do about it",
        3,
        {
          critical: true,
          guidance:
            "Source: www.acas.org.uk/sexual-harassment/steps-for-employers-to-prevent-sexual-harassment",
        },
      ),
      q(
        "Fair treatment",
        "Staff can name more than one person they could report harassment to",
        2,
        {
          guidance:
            "Ask three people. Don't ask whether anything happened to them. Source: www.acas.org.uk/sexual-harassment/steps-for-employers-to-prevent-sexual-harassment",
        },
      ),
      q(
        "Fair treatment",
        "Written disciplinary and grievance rules exist, and staff know where to find them",
        2,
        {
          guidance:
            "Source: www.acas.org.uk/acas-code-of-practice-on-disciplinary-and-grievance-procedures",
        },
      ),
      q("Fair treatment", "Managers know to ask about reasonable adjustments", 2, {
        guidance: "Source: www.gov.uk/reasonable-adjustments-for-disabled-workers",
      }),
      q(
        "Safety",
        "The risks of the work are assessed, and written down where there are 5 or more employees",
        3,
        { critical: true, guidance: "Source: www.legislation.gov.uk/uksi/1999/3242/regulation/3" },
      ),
      q("Safety", "First aid equipment and trained or appointed people cover every shift", 2, {
        guidance: "Source: www.legislation.gov.uk/uksi/1981/917/regulation/3",
      }),
      q("Safety", "Accident records are kept for at least 3 years", 2, {
        guidance: "Source: www.legislation.gov.uk/uksi/2013/1471/regulation/12",
      }),
      q("Safety", "The employers' liability certificate is in date and staff can see it", 2, {
        guidance: "Source: www.gov.uk/employers-liability-insurance",
      }),
      q(
        "Staff information",
        "Staff were told what is kept about them, and old records are removed",
        2,
        { guidance: "Source: www.gov.uk/personal-data-my-employer-can-keep-about-me" },
      ),
    ],
  },
};
export type ExampleKey = keyof typeof EXAMPLE_TEMPLATES;
