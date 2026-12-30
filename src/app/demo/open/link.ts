import { z } from "zod";

/** The personal link of a demo: /demo/open#<secret>. A browser never sends what follows "#" to a server by itself. */
export const DEMO_LINK_PATH = "/demo/open";
/** Holds the secret between the pages under /demo, out of reach of scripts. Gone after a day. */
export const DEMO_LINK_COOKIE = "fbhub-demo-link";

const SECRET = /^[A-Za-z0-9_-]{43}$/;

export const demoLink = (origin: string, secret: string) => `${origin}${DEMO_LINK_PATH}#${secret}`;

/** The secret in an address's "#" part, or null when it isn't one. */
export function secretFrom(hash: string): string | null {
  const secret = hash.replace(/^#/, "").trim();
  return SECRET.test(secret) ? secret : null;
}

/** What the database says about a link (public.demo_link). */
export const demoLinkSchema = z.object({
  state: z.enum(["none", "ended", "preparing", "failed", "open", "account", "sign_in"]),
  kind: z.enum(["own", "sample"]).optional(),
  ends_at: z.string().optional(),
  /** own, over: until when everything in it is kept */
  kept_until: z.string().nullish(),
  signed_in: z.boolean().optional(),
  business: z.string().optional(),
  name: z.string().optional(),
  email: z.string().optional(),
});
export type DemoLinkInfo = z.infer<typeof demoLinkSchema>;
