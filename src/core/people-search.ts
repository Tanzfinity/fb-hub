/** Finding a person in a list by any part of what the list shows. Pure. */

/** The words typed in the address (`?q=`), trimmed; anything else counts as nothing typed. */
export function searchWords(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().replace(/\s+/g, " ").slice(0, 80) : "";
}

/** Small letters and no accents, so "zoe" finds "Zoë". */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Whether every word typed is somewhere in the given texts, in any order. */
export function matchesSearch(q: string, texts: (string | null | undefined)[]): boolean {
  const all = plain(texts.filter(Boolean).join(" "));
  return plain(q)
    .split(" ")
    .every((word) => all.includes(word));
}

/** By name as a reader expects: accents and capitals do not change the place. */
export const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, "en-GB", { sensitivity: "base" });
