/**
 * Version of the published legal pages that people accept (docs/legal/drafts,
 * "Pilot version 1.0"). Raise it when the terms of service, data processing agreement
 * or acceptable use policy change in a way people must accept again: everyone is then
 * asked to accept the acceptable use policy once more, and the date and version are
 * recorded in public.legal_acceptances.
 */
export const LEGAL_VERSION = "1.0";

export const BUSINESS_DOCUMENTS = [
  "terms-of-service",
  "data-processing-agreement",
  "acceptable-use-policy",
] as const;
