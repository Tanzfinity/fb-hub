/** Where each rule in the policy pack and the HR audit was read. All opened on READ_ON. */
export const READ_ON = "2026-12-29";

export const SOURCES = {
  steps: {
    name: "Acas: preventing sexual harassment",
    url: "https://www.acas.org.uk/sexual-harassment/steps-for-employers-to-prevent-sexual-harassment",
  },
  sexual: { name: "Acas: sexual harassment", url: "https://www.acas.org.uk/sexual-harassment" },
  equality40: {
    name: "Equality Act 2010, section 40",
    url: "https://www.legislation.gov.uk/ukpga/2010/15/section/40",
  },
  equality: {
    name: "GOV.UK: discrimination, your rights",
    url: "https://www.gov.uk/discrimination-your-rights",
  },
  adjustments: {
    name: "GOV.UK: reasonable adjustments",
    url: "https://www.gov.uk/reasonable-adjustments-for-disabled-workers",
  },
  bullying: { name: "Acas: bullying at work", url: "https://www.acas.org.uk/bullying-at-work" },
  code: {
    name: "Acas Code of Practice on disciplinary and grievance procedures",
    url: "https://www.acas.org.uk/acas-code-of-practice-on-disciplinary-and-grievance-procedures/html",
  },
  whistle: { name: "GOV.UK: whistleblowing", url: "https://www.gov.uk/whistleblowing" },
  whistleAcas: {
    name: "Acas: whistleblowing at work",
    url: "https://www.acas.org.uk/whistleblowing-at-work",
  },
  ssp: { name: "GOV.UK: Statutory Sick Pay", url: "https://www.gov.uk/statutory-sick-pay" },
  holiday: {
    name: "GOV.UK: holiday entitlement",
    url: "https://www.gov.uk/holiday-entitlement-rights",
  },
  leaveRecords: {
    name: "Working Time Regulations 1998, regulation 16B",
    url: "https://www.legislation.gov.uk/uksi/1998/1833/regulation/16B",
  },
  safety2: {
    name: "Health and Safety at Work etc. Act 1974, section 2",
    url: "https://www.legislation.gov.uk/ukpga/1974/37/section/2",
  },
  safety7: {
    name: "Health and Safety at Work etc. Act 1974, section 7",
    url: "https://www.legislation.gov.uk/ukpga/1974/37/section/7",
  },
  risk: {
    name: "Management of Health and Safety at Work Regulations 1999, regulation 3",
    url: "https://www.legislation.gov.uk/uksi/1999/3242/regulation/3",
  },
  firstAid: {
    name: "Health and Safety (First-Aid) Regulations 1981, regulation 3",
    url: "https://www.legislation.gov.uk/uksi/1981/917/regulation/3",
  },
  injuries: {
    name: "RIDDOR 2013, regulation 12",
    url: "https://www.legislation.gov.uk/uksi/2013/1471/regulation/12",
  },
  poster: {
    name: "Health and Safety Information for Employees Regulations 1989, regulation 4",
    url: "https://www.legislation.gov.uk/uksi/1989/682/regulation/4",
  },
  data: { name: "GOV.UK: data protection", url: "https://www.gov.uk/data-protection" },
  staffData: {
    name: "GOV.UK: personal data an employer can keep",
    url: "https://www.gov.uk/personal-data-my-employer-can-keep-about-me",
  },
  tips: {
    name: "Code of practice on fair and transparent distribution of tips (from 01/01/2027)",
    url: "https://www.gov.uk/government/publications/fair-and-transparent-distribution-of-tips-revised-statutory-code-of-practice",
  },
  rightToWork: {
    name: "GOV.UK: checking a job applicant's right to work",
    url: "https://www.gov.uk/check-job-applicant-right-to-work",
  },
  particulars: {
    name: "GOV.UK: written statement of employment particulars",
    url: "https://www.gov.uk/employment-contracts-and-conditions/written-statement-of-employment-particulars",
  },
  union: {
    name: "GOV.UK: informing workers of their right to join a trade union",
    url: "https://www.gov.uk/government/publications/informing-workers-of-their-right-to-join-a-union-guidance/informing-workers-of-their-right-to-join-a-trade-union",
  },
  payslips: { name: "GOV.UK: payslips", url: "https://www.gov.uk/payslips" },
  wage: {
    name: "GOV.UK: employers and the minimum wage",
    url: "https://www.gov.uk/national-minimum-wage/employers-and-the-minimum-wage",
  },
  pension: {
    name: "GOV.UK: workplace pensions for employers",
    url: "https://www.gov.uk/workplace-pensions-employers",
  },
  insurance: {
    name: "GOV.UK: employers' liability insurance",
    url: "https://www.gov.uk/employers-liability-insurance",
  },
  hours: {
    name: "GOV.UK: maximum weekly working hours",
    url: "https://www.gov.uk/maximum-weekly-working-hours",
  },
  rest: { name: "GOV.UK: rest breaks at work", url: "https://www.gov.uk/rest-breaks-work" },
} as const;

export type SourceKey = keyof typeof SOURCES;
