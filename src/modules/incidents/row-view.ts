const PILL = { critical: "critical", high: "danger", medium: "warning", low: "neutral" } as const;
const TONE = { critical: "danger", high: "danger", medium: "warning", low: "accent" } as const;

/**
 * How an issue row looks. The severity word always shows as a pill (critical is the solid red
 * one); a resolved issue's row goes quiet so open ones stand out.
 */
export function issueRowView(issue: { severity: string; status: string }): {
  pill: (typeof PILL)[keyof typeof PILL];
  tone: (typeof TONE)[keyof typeof TONE] | "neutral";
} {
  const sev = (issue.severity in PILL ? issue.severity : "low") as keyof typeof PILL;
  return { pill: PILL[sev], tone: issue.status === "resolved" ? "neutral" : TONE[sev] };
}
