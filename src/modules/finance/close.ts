/** The daily close: what the database functions return, and the sums that the screens show. */

/** Ways to pay besides cash and card. */
export const PAY_TYPES = ["bank", "voucher", "guest_account", "other"] as const;
export type PayType = (typeof PAY_TYPES)[number];

export type Till = { id: string; name: string; float_pence: number; archived: boolean };
export type CloseSetup = {
  settings: {
    /** null: this property does not use daily close. */
    from_day: string | null;
    second_person: boolean;
    hide_report: boolean;
    reason_over_pence: number;
    count_window_days: number;
    pay_types: PayType[];
  };
  /** Those put away come last. */
  tills: Till[];
};
