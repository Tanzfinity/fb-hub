import { READ_ON, SOURCES, type SourceKey } from "./sources";

/**
 * Eleven short staff policies to start from. They are drafts: a business reads and changes them, a
 * solicitor checks them, and the SOP library's own approval publishes them.
 *
 * A line is either the business's own choice (plain text) or a rule we read somewhere ([text, source]).
 * Rules nobody could point to a source for were left out. [Square brackets] are for the business to fill in.
 */
export type PolicyLine = string | readonly [text: string, source: SourceKey];
export type Policy = {
  key: string;
  title: string;
  intro: string;
  sections: { heading: string; lines: PolicyLine[] }[];
};

export const STARTING_POINT = "A starting point. Have a solicitor check it before you use it.";

export const POLICIES: Policy[] = [
  {
    key: "hr_harassment",
    title: "Harassment and sexual harassment",
    intro:
      "Nobody here has to put up with harassment, from colleagues, managers, guests or suppliers.",
    sections: [
      {
        heading: "What it is",
        lines: [
          [
            "Harassment is unwanted behaviour linked to a protected characteristic, such as age, disability, race, religion, sex or sexual orientation, that violates someone's dignity or creates an offensive environment for them.",
            "equality",
          ],
          [
            "Sexual harassment is unwanted behaviour of a sexual nature that violates someone's dignity, or creates an intimidating, hostile, degrading, humiliating or offensive environment for them.",
            "sexual",
          ],
          ["It can be sexual harassment even if nobody meant it that way.", "sexual"],
        ],
      },
      {
        heading: "What we do",
        lines: [
          [
            "We must take all reasonable steps to prevent sexual harassment of our workers.",
            "steps",
          ],
          [
            "We must not let guests, suppliers or other people from outside harass an employee at work. That means taking all reasonable steps to prevent it.",
            "equality40",
          ],
          "We look at where the risk is higher, such as late shifts, alcohol, events, staff parties and working alone, and write down what we do about it. We look again at least once a year.",
          "Managers can ask a guest to stop, move a colleague away from a table, or ask a guest to leave.",
          "Everyone is told about this policy when they start.",
        ],
      },
      {
        heading: "How to tell us",
        lines: [
          "Tell your manager, or [name or job of a second person], if it is about your manager or you would rather not.",
          "You can also use Speak up in Taventra Hub, if it is switched on.",
          "Tell us about something you saw as well. You don't need proof.",
          "If you are in danger, call 999.",
        ],
      },
      {
        heading: "What happens next",
        lines: [
          "We listen, take it seriously, and talk with you about what you want to happen.",
          "Only the people who need to know are told.",
          "Somebody who isn't involved looks into it.",
          [
            "Treating somebody unfairly because they complained, or helped somebody who did, is victimisation, a form of discrimination.",
            "equality",
          ],
          "Harassment can lead to disciplinary action, up to dismissal.",
        ],
      },
    ],
  },
  {
    key: "hr_bullying",
    title: "Bullying",
    intro: "We work hard and fast. That is never a reason to bully somebody.",
    sections: [
      {
        heading: "What it is",
        lines: [
          [
            "Bullying has no definition in law. It can be described as unwanted behaviour that is offensive, intimidating, malicious or insulting, or a misuse of power that undermines, humiliates or harms somebody.",
            "bullying",
          ],
          [
            "It can happen once or often, face to face or online, at work or in other work situations.",
            "bullying",
          ],
          ["It can be aimed at a manager too.", "bullying"],
          "Examples here: shouting at or humiliating somebody during service, always giving one person the worst shifts, leaving somebody out of the group chat on purpose.",
        ],
      },
      {
        heading: "What isn't bullying",
        lines: [
          "Fair feedback about work, given calmly and in private, and reasonable instructions.",
        ],
      },
      {
        heading: "What to do",
        lines: [
          "If you feel able to, tell the person to stop.",
          "Tell your manager, or [name or job of a second person].",
          "Write down what happened, when, and who was there.",
          "We try to sort it out quickly. If that doesn't work, or it is serious, we use the grievance policy.",
          [
            "Bullying can be discrimination if it relates to a protected characteristic, such as age, race or disability.",
            "bullying",
          ],
        ],
      },
    ],
  },
  {
    key: "hr_disciplinary",
    title: "Disciplinary",
    intro:
      "How we deal with conduct or work that isn't good enough: fairly, and one step at a time.",
    sections: [
      {
        heading: "Before anything formal",
        lines: ["Most things are sorted out with a conversation. That isn't a warning."],
      },
      {
        heading: "The steps",
        lines: [
          ["We find out the facts first, without unreasonable delay.", "code"],
          [
            "Where it is possible in a misconduct case, one person looks into it and a different person holds the meeting.",
            "code",
          ],
          [
            "If there is a case to answer, we tell you in writing what it is about and what could happen, with enough detail to prepare. The letter gives the time and place of the meeting.",
            "code",
          ],
          [
            "You can bring a fellow worker, a trade union representative or a trade union official to a meeting that could lead to a formal warning or other disciplinary action.",
            "code",
          ],
          [
            "If the person you choose can't come, you can suggest another time. We must agree if it is reasonable and no more than 5 working days after the first date.",
            "code",
          ],
          ["At the meeting we explain the complaint, and you can answer it.", "code"],
          ["We tell you the decision in writing.", "code"],
        ],
      },
      {
        heading: "What can happen",
        lines: [
          "Nothing more, a first written warning, a final written warning, or dismissal.",
          "A first warning counts for [6] months and a final warning for [12] months.",
          "Very serious things, such as theft, violence, or working after drinking or taking drugs, can lead to dismissal without earlier warnings. We still follow the steps above.",
        ],
      },
      {
        heading: "Being sent home on full pay",
        lines: [
          [
            "Sometimes we suspend somebody with pay while we look into it. It should be as short as possible, we keep checking whether it is still needed, and it isn't a punishment.",
            "code",
          ],
        ],
      },
      {
        heading: "Appeal",
        lines: [
          ["You can appeal in writing if you think the decision is wrong.", "code"],
          "Please do so within [5] working days.",
          ["Where possible, a manager who wasn't involved before hears the appeal.", "code"],
          [
            "You can bring a companion to the appeal, and we give you the result in writing.",
            "code",
          ],
        ],
      },
    ],
  },
  {
    key: "hr_grievance",
    title: "Grievance",
    intro: "A grievance is a problem or complaint you raise with us about your work.",
    sections: [
      {
        heading: "First, talk",
        lines: [
          "Talk to your manager, or to [name or job of a second person] if it is about your manager. Many things can be put right that day.",
        ],
      },
      {
        heading: "Making it formal",
        lines: [
          [
            "If talking doesn't solve it, write to a manager who isn't the subject of the complaint. Say what it is about.",
            "code",
          ],
          [
            "We meet you without unreasonable delay. You explain it, and how you think it should be solved.",
            "code",
          ],
          [
            "If the grievance is about a duty we owe you, such as your contract or a legal right, you can bring a fellow worker, a trade union representative or a trade union official.",
            "code",
          ],
          ["We tell you the decision in writing, and what we will do.", "code"],
        ],
      },
      {
        heading: "Appeal",
        lines: [
          ["If you aren't happy with the outcome, appeal in writing and say why.", "code"],
          ["Where possible, a manager who wasn't involved before hears the appeal.", "code"],
          ["We give you the result in writing.", "code"],
        ],
      },
      {
        heading: "Fair treatment",
        lines: [
          "Nobody is treated worse for raising a grievance honestly.",
          [
            "If you raise a grievance while a disciplinary is going on, we may pause the disciplinary, or deal with both together if they are related.",
            "code",
          ],
        ],
      },
    ],
  },
  {
    key: "hr_whistleblowing",
    title: "Whistleblowing",
    intro: "If you see something wrong at work that affects other people, we want to know.",
    sections: [
      {
        heading: "What it covers",
        lines: [
          [
            "Reporting a crime, danger to health and safety, harm to the environment, a miscarriage of justice, breaking the law, sexual harassment, or covering any of these up.",
            "whistle",
          ],
          ["It must be in the public interest: it affects others.", "whistle"],
          [
            "A personal complaint about your own job is usually a grievance instead, unless it is in the public interest.",
            "whistle",
          ],
          "Examples here: unsafe food being served, blocked fire exits, people working who aren't allowed to, tips being kept back.",
        ],
      },
      {
        heading: "How to report",
        lines: [
          "Tell [name or job], or [name or job of a second person].",
          [
            "You can report without your name. We may not be able to take it as far if we don't have all the information.",
            "whistle",
          ],
          [
            "You can also tell a lawyer, or a prescribed person or body that deals with the subject. GOV.UK has the list.",
            "whistle",
          ],
        ],
      },
      {
        heading: "Protection",
        lines: [
          [
            "Workers are protected by law. You should not be treated unfairly or lose your job because you reported wrongdoing.",
            "whistle",
          ],
          [
            "This starts on your first day. Agency workers and apprentices are protected too.",
            "whistleAcas",
          ],
          [
            "No contract or agreement can stop a worker from making a whistleblowing report.",
            "whistle",
          ],
        ],
      },
      {
        heading: "What we do",
        lines: [
          "We tell you we have received it within [5] working days, look into it, and tell you what we can about the outcome.",
          "We keep your name to those who need it.",
        ],
      },
    ],
  },
  {
    key: "hr_equality",
    title: "Equality",
    intro: "People are hired, paid, trained and promoted here for what they can do.",
    sections: [
      {
        heading: "What the law protects",
        lines: [
          [
            "Age, disability, gender reassignment, marriage and civil partnership, pregnancy and maternity, race, religion or belief, sex, and sexual orientation.",
            "equality",
          ],
          [
            "It covers recruitment, pay and terms, training, promotion, redundancy and dismissal.",
            "equality",
          ],
        ],
      },
      {
        heading: "What discrimination can look like",
        lines: [
          [
            "Direct: treating somebody less favourably because of a protected characteristic.",
            "equality",
          ],
          [
            "Indirect: a rule for everyone that puts some people at an unfair disadvantage, and can't be justified.",
            "equality",
          ],
          ["Harassment: see our harassment policy.", "equality"],
          ["Victimisation: treating somebody unfairly because they complained.", "equality"],
        ],
      },
      {
        heading: "What we do",
        lines: [
          "We ask every applicant for a job the same kind of questions, about the work.",
          "We share out shifts, sections and training fairly.",
          [
            "We make reasonable adjustments so that disabled workers and people with health conditions aren't at a substantial disadvantage. Tell us what would help.",
            "adjustments",
          ],
          "We try to fit in religious days and dress, where it is safe.",
        ],
      },
      {
        heading: "If something isn't right",
        lines: [
          "Tell your manager or [name or job of a second person], or use the grievance policy.",
        ],
      },
    ],
  },
  {
    key: "hr_sickness",
    title: "Sickness",
    intro: "If you are ill, tell us early, rest, and come back when you are well.",
    sections: [
      {
        heading: "Tell us",
        lines: [
          "Call [number] at least [2] hours before your shift. Please don't send a message through a colleague.",
          "Say what is wrong in a few words, if you are happy to, and when you think you will be back.",
          "Tell us at once if you have been sick, had diarrhoea, or have an infected cut or skin infection. Don't come in to work with food until we have agreed when you can.",
        ],
      },
      {
        heading: "Proof",
        lines: [
          [
            "If you are off for more than 7 days in a row, counting days you don't work, you must give us a fit note.",
            "ssp",
          ],
          [
            "A GP or hospital doctor, registered nurse, occupational therapist, pharmacist or physiotherapist can give you one.",
            "ssp",
          ],
          "For 7 days or fewer, we ask you to confirm the dates and the reason yourself.",
        ],
      },
      {
        heading: "Sick pay",
        lines: [
          [
            "If you qualify, you get Statutory Sick Pay for the full days you would normally have worked, for up to 28 weeks. It is a set weekly amount or 80% of your normal weekly earnings, whichever is lower.",
            "ssp",
          ],
          ["You need to have been ill for at least one full working day.", "ssp"],
          "[Say here if you pay more than this.]",
        ],
      },
      {
        heading: "Coming back",
        lines: [
          "Your manager has a short, private talk with you: how are you, and is there anything we should change?",
          [
            "If you are disabled or have a health condition, we look at reasonable adjustments, such as a phased return.",
            "adjustments",
          ],
          ["You keep building up holiday while you are off sick.", "holiday"],
        ],
      },
    ],
  },
  {
    key: "hr_holiday",
    title: "Holiday",
    intro: "Everybody needs time off. Ask early, and we will try to say yes.",
    sections: [
      {
        heading: "How much",
        lines: [
          [
            "Almost all workers get at least 5.6 weeks' paid holiday a year. For 5 days a week that is 28 days.",
            "holiday",
          ],
          ["Part-time staff get 5.6 weeks of their own working week.", "holiday"],
          [
            "People with irregular hours, or who work part of the year, build up holiday as they work, up to 5.6 weeks.",
            "holiday",
          ],
          "Bank holidays [are / aren't] part of this. Our holiday year starts on [date].",
        ],
      },
      {
        heading: "Asking",
        lines: [
          "Ask in Taventra Hub. It is agreed when it says approved, so please don't book travel before then.",
          [
            "Unless your contract says otherwise, ask at least twice as long before as the time you want off, plus 1 day. For 1 day off, that is 3 days before.",
            "holiday",
          ],
          [
            "We can say no to certain dates, with as much notice as the holiday is long, plus 1 day. We can't refuse to let you take your holiday at all.",
            "holiday",
          ],
          "Busy times when we agree less holiday: [dates].",
        ],
      },
      {
        heading: "Carrying over",
        lines: [
          ["Your contract says how many days you can carry into the next year.", "holiday"],
          [
            "If you couldn't take holiday because of sickness or family leave, the law lets you carry over more. Ask us.",
            "holiday",
          ],
        ],
      },
      {
        heading: "If you are ill on holiday, or leave",
        lines: [
          "Tell us on the first day you are ill, and we can talk about moving the holiday.",
          "When you leave, we work out what you have left or have taken too much of.",
        ],
      },
    ],
  },
  {
    key: "hr_safety",
    title: "Health and safety",
    intro: "Everyone goes home well. No service is worth an injury.",
    sections: [
      {
        heading: "What we do",
        lines: [
          [
            "We must look after the health, safety and welfare of our employees at work, as far as is reasonably practicable. That includes safe equipment, safe ways of working, and training.",
            "safety2",
          ],
          ["We assess the risks to staff and to other people, such as guests.", "risk"],
          "[Name] is in charge of health and safety here.",
          "We talk to staff about risks and listen to ideas.",
        ],
      },
      {
        heading: "What you do",
        lines: [
          ["Take reasonable care of yourself and of others.", "safety7"],
          ["Work with us on safety, so that we can do what the law asks.", "safety7"],
          "Use equipment only when you have been shown how. Keep guards on slicers and mixers.",
          "Clean up spills at once, wear closed shoes with a good grip, and ask for help with heavy loads.",
          "Follow the instructions for cleaning products. Never mix them.",
          "Stop and tell a manager if something isn't safe. Nobody gets into trouble for that.",
        ],
      },
      {
        heading: "Accidents",
        lines: [
          "Get first aid, then tell a manager the same day. Near misses too.",
          "We write down every accident and look at how to stop it happening again.",
          "First aiders: [names]. First aid box: [place].",
        ],
      },
      {
        heading: "Fire",
        lines: [
          "Raise the alarm, leave by the nearest safe exit, and go to [meeting point]. Don't go back in.",
          "Keep exits and fire doors clear.",
        ],
      },
    ],
  },
  {
    key: "hr_staff_data",
    title: "Data protection for staff",
    intro: "What we keep about you, why, and what you can ask for.",
    sections: [
      {
        heading: "What we keep",
        lines: [
          "Your name and contact details, emergency contacts, contract, pay, hours, holiday and absence, training, right to work checks, and any formal meetings.",
          "We use it to employ you, pay you, plan shifts and keep you safe.",
          [
            "Sensitive information, such as health, religion or trade union membership, has stronger protection in law.",
            "data",
          ],
          ["We must keep sensitive data more securely than other data.", "staffData"],
        ],
      },
      {
        heading: "How we look after it",
        lines: [
          [
            "Your information must be used fairly and openly, for clear purposes, be accurate, be no more than is needed, be kept safe, and be kept no longer than necessary.",
            "data",
          ],
          "Only people who need it for their job can open it.",
          "How long we keep each kind is listed in [place].",
        ],
      },
      {
        heading: "What you can ask for",
        lines: [
          [
            "You have the right to know what we keep and how we use it, to see it, and to have mistakes corrected. In some cases you can ask us to delete it, or object to how we use it.",
            "data",
          ],
          [
            "If you ask for a copy, you normally get it within 1 month. If it is complicated we can take up to 2 months more, and we tell you why.",
            "data",
          ],
          "Ask [name or job]. If you aren't happy, you can complain to the Information Commission (ICO).",
        ],
      },
      {
        heading: "What you do",
        lines: [
          "Don't share colleagues' or guests' details, photos or numbers without a work reason.",
          "Don't share your login. Tell us at once if a phone, a paper or a message went to the wrong person.",
        ],
      },
    ],
  },
  {
    key: "hr_tips",
    title: "Tips",
    intro: "Tips belong to the staff. This says how they are shared here.",
    sections: [
      {
        heading: "The rules",
        lines: [
          [
            "All tips and service charges we control go to workers without deductions, except things like income tax.",
            "tips",
          ],
          [
            "They are paid at the latest by the end of the month after the month the customer paid.",
            "tips",
          ],
          ["They are shared fairly and openly.", "tips"],
        ],
      },
      {
        heading: "How we share",
        lines: [
          "Tips we accept: [cash, card, service charge].",
          "They are shared between [who], by [hours worked / points for each job / other way].",
          "Agency workers: [how they share].",
          "Tips are paid with [wages, each month].",
        ],
      },
      {
        heading: "Having a say",
        lines: [
          [
            "We ask staff, or their representatives if there are any, when we write or review this policy. We look at it at least every 3 years.",
            "tips",
          ],
          ["We share a summary of what people said, without names.", "tips"],
        ],
      },
      {
        heading: "Checking",
        lines: [
          [
            "We keep a record of tips and who got what for 3 years. You can ask in writing, once in any 3 months, to see the total and your own share. We answer within 4 weeks.",
            "tips",
          ],
          "If something looks wrong, tell [name or job]. If that doesn't help, use the grievance policy.",
        ],
      },
    ],
  },
];

const lineText = (line: PolicyLine) => (typeof line === "string" ? line : line[0]);
const sourcesOf = (policy: Policy) => [
  ...new Set(
    policy.sections.flatMap((s) => s.lines.flatMap((l) => (typeof l === "string" ? [] : [l[1]]))),
  ),
];
const readOn = READ_ON.split("-").reverse().join("/");

/** The text of the draft in the SOP library (its small Markdown: headings and bullets). */
export function policyBody(policy: Policy) {
  return [
    `**${STARTING_POINT}** Fill in the parts in [square brackets] and delete this line.`,
    policy.intro,
    ...policy.sections.map((s) =>
      [`## ${s.heading}`, ...s.lines.map((l) => `- ${lineText(l)}`)].join("\n"),
    ),
    [
      `## Where the rules come from`,
      ...sourcesOf(policy).map((k) => `- ${SOURCES[k].name} (read ${readOn})`),
    ].join("\n"),
  ].join("\n\n");
}

/** The copy in docs/legal/hr-policies: each rule beside its source, for the solicitor who checks it. */
export function policyDocument(policy: Policy) {
  return [
    `# ${policy.title}`,
    `> ${STARTING_POINT} Made from \`src/modules/hr/policy-pack/policies.ts\`; change it there. "[V]" is a rule read at its source on ${readOn}. Lines without it are our suggestion.`,
    policy.intro,
    ...policy.sections.map((s) =>
      [
        `## ${s.heading}\n`,
        ...s.lines.map((l) =>
          typeof l === "string"
            ? `- ${l}`
            : `- ${l[0]} [V: [${SOURCES[l[1]].name}](${SOURCES[l[1]].url})]`,
        ),
      ].join("\n"),
    ),
  ]
    .join("\n\n")
    .concat("\n");
}
