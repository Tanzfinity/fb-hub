/** Payroll files that are kept (public.pay_runs). Pure. */
import type { PayrollColumn } from "@/core/integrations/payroll/columns";

export type PayRunItem = {
  id: string;
  from: string;
  to: string;
  location_id: string | null;
  location: string | null;
  /** Made by somebody limited to some properties, for those. */
  mine: boolean;
  /** This reader makes files of the same kind: the whole business, or the same properties. */
  yours: boolean;
  state: "made" | "replaced" | "taken_back";
  people: number;
  made_at: string;
  made_by: string | null;
  closed_at: string | null;
  downloaded_at: string | null;
  bonus_pence: number;
  tips_pence: number;
  overlaps: boolean;
};
export type PayWaiting = { bonuses: number; bonus_pence: number; tips: number; tips_pence: number };
export type PayLayout = { columns: PayrollColumn[]; updated_at: string } | null;

/** The file in use for exactly this period and property, which a new one would replace. */
export const fileInUse = (runs: readonly PayRunItem[], from: string, to: string, loc: string) =>
  runs.find(
    (r) =>
      r.state === "made" &&
      r.yours &&
      r.from === from &&
      r.to === to &&
      (r.location_id ?? "") === loc,
  ) ?? null;

export const extrasCount = (w: PayWaiting | null | undefined) => (w ? w.bonuses + w.tips : 0);
