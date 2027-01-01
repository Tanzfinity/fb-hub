/** Who opened a page of Taventra Hub last on this device: an id, read by the other tabs. */
const KEY = "fbhub:person";

/**
 * On a shared tablet a page can stay open while somebody else signs in from another tab. The server refuses what such a page sends
 * (src/lib/page-person.ts); this tells the page before anything more is typed or ticked on it, because an answer given there would
 * wait under the first person's name. `tell(true)`: somebody else is signed in now. `tell(false)`: the person is back.
 * Returns the function that stops it. Where storage is blocked only the server's answer is left.
 */
export function watchDevicePerson(
  first: string,
  now: string,
  tell: (other: boolean) => void,
): () => void {
  let other = false;
  const look = () => {
    let last: string | null = null;
    try {
      last = localStorage.getItem(KEY);
    } catch {}
    if (last === null || (last !== first) === other) return;
    other = last !== first;
    tell(other);
  };
  try {
    localStorage.setItem(KEY, now);
  } catch {}
  look();
  const moments = ["storage", "focus", "pageshow"];
  for (const moment of moments) window.addEventListener(moment, look);
  return () => {
    for (const moment of moments) window.removeEventListener(moment, look);
  };
}
