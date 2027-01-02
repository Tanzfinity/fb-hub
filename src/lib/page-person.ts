import { PAGE_PERSON_HEADER } from "./signed-out";

/**
 * A page stays open when its person signs out, and on a shared tablet somebody else then signs in from another tab. Without more, what
 * waits on the page or the device would be saved under the name of whoever is signed in. So every server action
 * says whose page it comes from, and the proxy refuses it when that is not the person who is signed in (src/lib/supabase/proxy.ts).
 * The id is only compared: what is stored always comes from the session.
 */
let person: string | null = null;
let installed: typeof window.fetch | null = null;

/** Next.js has no option to add a header to its server actions: they go through window.fetch, so it is added there. */
function install() {
  if (installed && window.fetch === installed) return;
  const before = window.fetch;
  installed = (input, init) => {
    if (person === null || !init?.headers) return before(input, init);
    const headers = new Headers(init.headers);
    if (!headers.has("next-action")) return before(input, init);
    headers.set(PAGE_PERSON_HEADER, person);
    return before(input, { ...init, headers });
  };
  window.fetch = installed;
}

/** From now on this page is theirs, until the returned function is called. Inside a page that has a person already it does nothing. */
export function pagePerson(id: string): () => void {
  install();
  if (person !== null) return () => {};
  person = id;
  return () => {
    person = null;
  };
}
