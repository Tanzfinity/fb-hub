// The practice Xero of demos: the same reading of the same kind of answers, from files in this folder. It calls nobody and
// has no key. Its "sign-in page" is a page of Taventra Hub that says it is practice.
import { IntegrationError } from "../errors.ts";
import type { Transport } from "../types.ts";
import connections from "./fixtures/connections.json" with { type: "json" };
import organisations from "./fixtures/organisations.json" with { type: "json" };
import profitAndLoss from "./fixtures/profit-and-loss.json" with { type: "json" };
import tracking from "./fixtures/tracking-categories.json" with { type: "json" };
import type { AccountsProvider } from "./provider.ts";
import { NO_KEYS } from "./session.ts";
import { createXero } from "./xero.ts";

export const PRACTICE_CODE = "practice";

const ok = (body: unknown) => ({ status: 200, text: JSON.stringify(body) });

/** Answers as Xero would, from the files; an address that is not in them is refused. */
export const practiceTransport: Transport = async ({ url, method, headers }) => {
  const { pathname, search } = new URL(url);
  const org = headers["xero-tenant-id"];
  if (pathname === "/connections" && method === "GET") return ok(connections.answer);
  if (pathname.startsWith("/connections/") && method === "DELETE") return { status: 204, text: "" };
  if (method === "GET" && pathname.endsWith("/Organisation")) {
    const one = organisations.answers[org as keyof typeof organisations.answers];
    return one ? ok(one) : { status: 403, text: "" };
  }
  if (method === "GET" && pathname.endsWith("/TrackingCategories")) return ok(tracking.answer);
  if (
    method === "GET" &&
    pathname.endsWith("/Reports/ProfitAndLoss") &&
    !search.includes("tracking")
  )
    return ok(profitAndLoss.answer);
  return { status: 404, text: "" };
};

/** signInPage: the address of the practice page in this app. */
export function createMockXero(signInPage: string): AccountsProvider {
  const xero = createXero({
    transport: practiceTransport,
    clientId: "practice",
    clientSecret: "practice",
    returnUrl: signInPage,
  });
  return {
    ...xero,
    key: "mock_xero",
    signInUrl: (state) => `${signInPage}?state=${encodeURIComponent(state)}`,
    exchange: async (code) => {
      if (code !== PRACTICE_CODE) throw new IntegrationError("auth", "sign-in");
      return NO_KEYS;
    },
    renew: async () => NO_KEYS,
  };
}
