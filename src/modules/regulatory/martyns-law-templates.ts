/**
 * Starting text for the Martyn's Law pack: four procedure SOPs (drafts the business edits and
 * publishes) and four on-demand drill checklists. This is content for the business's own records,
 * written in British English; the descriptions follow the GOV.UK standard duty factsheet
 * (updated 24/07/2026). It never says a venue complies or is safe, and drills record a number of
 * people, never names.
 */
import type { Procedure } from "./martyns-law";

export type DrillItem = { kind: "check" | "number" | "text"; label: string; required: boolean };
export type PackTemplate = {
  sopTitle: string;
  sopBody: string;
  drillName: string;
  drillItems: DrillItem[];
};

const ADAPT =
  "**Adapt this to your venue.** This is a starting point, not legal advice. Change every step so it fits your building, your team and the number of people you expect, then send it for approval.";

function drill(name: string, steps: string[]): Pick<PackTemplate, "drillName" | "drillItems"> {
  return {
    drillName: name,
    drillItems: [
      { kind: "number", label: "Number of people taking part", required: true },
      ...steps.map((label) => ({ kind: "check" as const, label, required: true })),
      { kind: "text", label: "How did it go?", required: true },
      { kind: "text", label: "What will we change?", required: false },
    ],
  };
}

export const PACK_TEMPLATES: Record<Procedure, PackTemplate> = {
  evacuation: {
    sopTitle: "Martyn's Law: evacuation procedure",
    sopBody: [
      ADAPT,
      "## What this covers",
      "Getting people away from danger by moving them out of the premises, or out of part of it.",
      "## Who decides",
      "- The manager on duty decides to evacuate. If they are not reachable, the most senior person present decides.",
      "## Steps",
      "1. Raise the alarm and tell staff using the agreed signal.",
      "2. Staff guide guests to the nearest exit that leads away from the danger, not towards it.",
      "3. Check toilets, back rooms and outside areas on the way out if it is possible to do so.",
      "4. Move everyone well away from the building to the assembly point, or a second point if the first is not usable.",
      "5. Call 999 and give the address, what happened and where people are gathering.",
      "6. Do not go back in until the emergency services say so.",
      "## Telling staff",
      "- Every member of staff reads this procedure and knows their role.",
    ].join("\n\n"),
    ...drill("Martyn's Law drill: evacuation", [
      "Alarm or signal given and understood",
      "Exits away from the danger used",
      "Everyone reached the assembly point",
      "Head count done",
    ]),
  },
  invacuation: {
    sopTitle: "Martyn's Law: invacuation procedure",
    sopBody: [
      ADAPT,
      "## What this covers",
      "Moving people away from danger to a place inside the premises where they are less at risk of harm, for example when the danger is outside.",
      "## Who decides",
      "- The manager on duty decides. If they are not reachable, the most senior person present decides.",
      "## Steps",
      "1. Give the agreed signal so staff know to move people inside.",
      "2. Bring guests in from outside areas, doorways and windows.",
      "3. Move everyone to the chosen inside area, away from glass and entrances.",
      "4. Call 999 when you can do so without putting yourself at risk, and give the address and what is happening.",
      "5. Keep people calm and informed until the emergency services say it is over.",
      "## Telling staff",
      "- Every member of staff reads this procedure and knows the inside area to use.",
    ].join("\n\n"),
    ...drill("Martyn's Law drill: invacuation", [
      "Signal given and understood",
      "Outside areas cleared",
      "Everyone moved to the inside area",
      "Head count done",
    ]),
  },
  lockdown: {
    sopTitle: "Martyn's Law: lockdown procedure",
    sopBody: [
      ADAPT,
      "## What this covers",
      "Securing the premises to stop people entering or leaving while there is a danger nearby.",
      "## Who decides",
      "- The manager on duty decides. If they are not reachable, the most senior person present decides.",
      "## Steps",
      "1. Give the agreed lockdown signal.",
      "2. Close and lock the doors that can be locked, starting with the main entrances.",
      "3. Move people away from doors and windows and keep them out of sight where possible.",
      "4. Call 999 and give the address and what is happening.",
      "5. Keep phones on silent and do not open the doors until the emergency services say so.",
      "## Telling staff",
      "- Every member of staff reads this procedure and knows which doors they lock.",
    ].join("\n\n"),
    ...drill("Martyn's Law drill: lockdown", [
      "Signal given and understood",
      "Doors locked in the agreed order",
      "People moved away from doors and windows",
      "Time to lock down noted",
    ]),
  },
  communication: {
    sopTitle: "Martyn's Law: communication procedure",
    sopBody: [
      ADAPT,
      "## What this covers",
      "Making sure people at the premises get the information they need during an incident.",
      "## How we tell staff",
      "- The agreed signals for evacuation, invacuation and lockdown, and who gives them.",
      "- A back-up way to reach staff, for example radios or a group message.",
      "## How we tell guests",
      "- Short, calm instructions from staff, and announcements where the venue has a system.",
      "## Who calls 999",
      "- The manager on duty, or the first member of staff able to do so.",
      "## Telling staff",
      "- Every member of staff reads this procedure and knows the signals.",
    ].join("\n\n"),
    ...drill("Martyn's Law drill: communication", [
      "Every member of staff on shift got the message",
      "Back-up way to reach staff tested",
      "Guest announcement practised",
    ]),
  },
};
