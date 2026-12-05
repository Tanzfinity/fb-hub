export type MfaLevel = {
  /** "aal2" once this session has passed two-step sign-in. */
  current: "aal1" | "aal2";
  /** "aal2" when the person has a verified authenticator app. */
  next: "aal1" | "aal2";
};

/**
 * The two-step sign-in state from the session's verified `aal` claim and the person's
 * authenticator apps as the Auth server reports them (only finished ones count).
 */
export function mfaLevelFrom(
  aal: "aal1" | "aal2",
  factors: ReadonlyArray<{ status: string }> | undefined,
): MfaLevel {
  const hasApp = (factors ?? []).some((f) => f.status === "verified");
  return { current: aal, next: hasApp ? "aal2" : aal };
}
