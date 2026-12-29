/** Benefits: what there is, and who joined. Pure. */
export const BENEFIT_KINDS = [
  "pension",
  "health",
  "life",
  "shares",
  "discount",
  "meals",
  "travel",
  "other",
] as const;
export type BenefitKind = (typeof BENEFIT_KINDS)[number];
export const MEMBER_STATES = ["offered", "joined", "left", "declined"] as const;
export type MemberState = (typeof MEMBER_STATES)[number];

type Line = {
  state: MemberState;
  on_date: string;
  joined_on: string | null;
  shares: number | null;
  note: string | null;
  /** Missing for a reader without pay access. */
  amount_pence?: number | null;
  amount_every?: "month" | "year" | null;
};
export type BenefitMember = Line & { membership_id: string; name: string };
type About = {
  id: string;
  kind: BenefitKind;
  name: string;
  provider: string | null;
  about: string | null;
  who_for: string | null;
  link: string | null;
};
export type Benefit = About & { updated_at: string; ended: boolean; members: BenefitMember[] };
export type MyBenefit = About & { mine: Line | null };
export type BenefitsPage = { can_edit: boolean; can_see_amounts: boolean; benefits: Benefit[] };
