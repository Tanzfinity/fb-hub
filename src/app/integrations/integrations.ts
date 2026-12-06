/**
 * The public list of integrations shown on /integrations (spec §8.4, owner 06/12/2026).
 * Nothing here is "available": a system moves only from planned to in development until a
 * live connection has worked for a real customer. Claims about a vendor's API live only in
 * docs/INTEGRATIONS_RESEARCH.md; entries not researched there make no such claims.
 * Each logo is the vendor's own file (sources in INTEGRATIONS_RESEARCH.md); `logo: null`
 * shows a lettermark instead.
 */
export type IntegrationCategory = "pms" | "epos" | "accounting" | "payroll";
export type IntegrationStatus = "in_development" | "planned";

export type Integration = {
  key: string;
  name: string;
  category: IntegrationCategory;
  status: IntegrationStatus;
  /** A path under /integrations/ in public/, or null for a lettermark. */
  logo: string | null;
  /** True when docs/INTEGRATIONS_RESEARCH.md covers the vendor. */
  researched: boolean;
};

export const INTEGRATION_CATEGORIES: IntegrationCategory[] = [
  "pms",
  "epos",
  "accounting",
  "payroll",
];

const pms = (
  key: string,
  name: string,
  status: IntegrationStatus,
  researched: boolean,
  logo: string | null = null,
): Integration => ({
  key,
  name,
  category: "pms",
  status,
  logo,
  researched,
});

const planned = (
  category: IntegrationCategory,
  key: string,
  name: string,
  logo: string | null = null,
): Integration => ({
  key,
  name,
  category,
  status: "planned",
  logo,
  researched: true,
});

export const INTEGRATIONS: Integration[] = [
  // Hotel systems: the four connectors built next, in this order (owner, 06/12/2026).
  pms("rezlynx", "Guestline RezLynx", "in_development", true),
  pms("mews", "Mews", "in_development", true),
  pms("cloudbeds", "Cloudbeds", "in_development", true),
  pms("little_hotelier", "Little Hotelier (SiteMinder)", "in_development", true),
  // Not researched yet: their pages make no claims about the vendor's API.
  pms("opera_cloud", "Oracle OPERA Cloud", "planned", false, "/integrations/opera_cloud.svg"),
  pms("apaleo", "apaleo", "planned", false),
  pms("eviivo", "eviivo", "planned", false),
  pms("newbook", "Newbook", "planned", false),
  // Tills: every EPOS system in INTEGRATIONS_RESEARCH.md §1.
  planned("epos", "square", "Square"),
  planned("epos", "zettle", "Zettle (PayPal)"),
  planned("epos", "sumup", "SumUp (card payments)"),
  planned("epos", "sumup_pos", "SumUp POS (formerly Goodtill)"),
  planned("epos", "epos_now", "Epos Now"),
  planned("epos", "lightspeed", "Lightspeed Restaurant (K-Series)"),
  planned("epos", "toast", "Toast"),
  planned("epos", "tevalis", "Tevalis"),
  planned("epos", "zonal", "Zonal"),
  planned("epos", "vita_mojo", "Vita Mojo"),
  // Accounting: INTEGRATIONS_RESEARCH.md §2.
  planned("accounting", "xero", "Xero"),
  planned("accounting", "quickbooks", "QuickBooks Online"),
  planned("accounting", "sage_accounting", "Sage Accounting"),
  // Payroll: the file export pack, INTEGRATIONS_RESEARCH.md §3 and shortlist item 1.
  planned(
    "payroll",
    "payroll_csv",
    "Payroll file export (BrightPay, Sage 50 Payroll, Moneysoft, IRIS)",
  ),
];

export function getIntegration(key: string): Integration | undefined {
  return INTEGRATIONS.find((i) => i.key === key);
}

/** One or two capital letters from the first two words, e.g. "Guestline RezLynx" → "GR". */
export function lettermark(name: string): string {
  const words = name
    .replace(/\([^)]*\)/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter(Boolean);
  return words
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}
