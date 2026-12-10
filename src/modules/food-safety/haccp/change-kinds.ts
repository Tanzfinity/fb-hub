/**
 * Kinds of change that trigger a HACCP review. Kept out of the "use client" dialog so that
 * server pages get the real array (a value imported from a client module is only a reference).
 */
export const CHANGE_KINDS = ["dish", "supplier", "equipment", "process", "other"] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];
