/**
 * Company details shown in the footer and the legal pages (Companies Act 2006
 * trading disclosures, E-Commerce Regulations 2002 reg. 6, Provision of Services
 * Regulations 2009). Owner decisions 05/12/2026 and 25/12/2026. A value still null is left
 * out of the footer and appears by itself once filled in here. The law asks for these details:
 * docs/LAUNCH_REMINDERS.md §1a lists what is missing and must be filled in before launch.
 * There is no registered company yet, so only the product name is shown: `legalName` stays null
 * until the company is incorporated (then fill in the number and the registered office with it).
 * Not registered for VAT, so no VAT number is shown.
 */
export const company = {
  legalName: null as string | null,
  productName: "Taventra Hub",
  registeredIn: "England and Wales",
  registeredOffice: null as string | null,
  companyNumber: null as string | null,
  email: null as string | null,
  telephone: null as string | null,
  icoNumber: null as string | null,
};

/** Values for the {{TOKENS}} used in docs/legal/drafts/*.md. */
export const legalTokens: Record<string, string | null> = {
  EMAIL: company.email,
  TELEPHONE: company.telephone,
  COMPANY_NUMBER: company.companyNumber,
  ICO_NUMBER: company.icoNumber,
};
