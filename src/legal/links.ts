/** Paths of the published legal pages that the app links to (see /legal). */
export const legalPaths = {
  index: "/legal",
  terms: "/legal/terms-of-service",
  website: "/legal/website-terms-of-use",
  privacy: "/legal/privacy-notice",
  cookies: "/legal/cookie-notice",
  acceptableUse: "/legal/acceptable-use-policy",
  dpa: "/legal/data-processing-agreement",
  subProcessors: "/legal/sub-processors",
  ai: "/legal/ai-assistant-notice",
  staffPrivacy: "/legal/staff-privacy-notice-template",
  accessibility: "/legal/accessibility-statement",
  complaints: "/legal/complaints",
} as const;

export type LegalLinkKey = keyof typeof legalPaths;

/** The short set of links shown in the footer of public pages and in the app menus. */
export const shortLegalLinks: LegalLinkKey[] = [
  "website",
  "privacy",
  "cookies",
  "accessibility",
  "complaints",
];
