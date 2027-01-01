/**
 * The quiet line of a row: the words there are, with " · " between them. A word that is already
 * there is not said again (a job title that is also the role, a kind that is also the place).
 */
export function joinWords(words: (string | null | undefined | false)[]): string {
  const said = new Set<string>();
  return words
    .filter((w): w is string => {
      if (!w) return false;
      const key = w.trim().toLocaleLowerCase("en-GB");
      if (said.has(key)) return false;
      said.add(key);
      return true;
    })
    .join(" · ");
}
