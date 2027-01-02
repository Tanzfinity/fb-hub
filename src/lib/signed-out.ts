/** What the proxy answers a server action of somebody whose sign-in ended, and what the page then shows. */
export const SIGNED_OUT = "SIGNED_OUT";
/** And one from a page that was made for somebody other than the person who is signed in now. */
export const OTHER_PERSON = "OTHER_PERSON";
/** Whose page a server action comes from (src/lib/page-person.ts). Only ever compared with the session. */
export const PAGE_PERSON_HEADER = "x-page-person";
