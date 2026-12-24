import type { ActionResult } from "@/core/action-result";

/** "Who does what" with one Save: which people changed, and what is sent for each of them. */
export type WhoTreatment = { id: string; name: string };
export type WhoPerson = {
  id: string;
  name: string;
  /** Treatments saved for them now. */
  linked: string[];
};
/** Boxes changed on this page and not saved yet: person, treatment, ticked or not. */
export type Ticks = Record<string, Record<string, boolean>>;

export const withTick = (ticks: Ticks, person: string, treatment: string, on: boolean): Ticks => ({
  ...ticks,
  [person]: { ...ticks[person], [treatment]: on },
});

/** What is ticked for a person: what is saved, with the boxes changed here on top. */
export function ticked(person: WhoPerson, ticks: Ticks): Set<string> {
  const on = new Set(person.linked);
  for (const [id, yes] of Object.entries(ticks[person.id] ?? {})) {
    if (yes) on.add(id);
    else on.delete(id);
  }
  return on;
}

export function changedPeople(people: WhoPerson[], treatments: WhoTreatment[], ticks: Ticks) {
  return people.filter((p) => {
    const now = ticked(p, ticks);
    return treatments.some((t) => now.has(t.id) !== p.linked.includes(t.id));
  });
}

/**
 * Sends each changed person on their own, with the property whose treatments are listed: what they
 * do at another property is left alone. Someone nobody changed is not sent.
 */
export async function saveChanged({
  orgSlug,
  locationId,
  treatments,
  people,
  ticks,
  action,
  words,
}: {
  orgSlug: string;
  locationId: string;
  treatments: WhoTreatment[];
  people: WhoPerson[];
  ticks: Ticks;
  action: (state: ActionResult, fd: FormData) => Promise<ActionResult>;
  words: { nothing: string; failed: (name: string, message: string) => string };
}): Promise<{ result: ActionResult; saved: string[] }> {
  const saved: string[] = [];
  const failed: string[] = [];
  let last: ActionResult = { status: "success", message: words.nothing };
  for (const person of changedPeople(people, treatments, ticks)) {
    const on = ticked(person, ticks);
    const fd = new FormData();
    fd.set("orgSlug", orgSlug);
    // The property these tick boxes belong to: only its treatments are changed.
    fd.set("locationId", locationId);
    fd.set("membershipId", person.id);
    for (const t of treatments) if (on.has(t.id)) fd.append("treatments", t.id);
    const result = await action({}, fd);
    if (result.status === "success") {
      saved.push(person.id);
      last = result;
    } else failed.push(words.failed(person.name, result.message ?? ""));
  }
  return {
    saved,
    result: failed.length
      ? { status: "error", message: failed.join(" "), at: Date.now() }
      : { ...last, at: Date.now() },
  };
}
