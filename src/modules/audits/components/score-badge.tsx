import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/feedback";

/** Score with a word as well as a colour: "86% · Pass", "72% · Below pass mark". */
export function ScoreBadge({
  pct,
  passed,
  criticalFailed,
}: {
  pct: number | null;
  passed: boolean | null;
  criticalFailed: boolean | null;
}) {
  const t = useTranslations("audits");
  if (pct === null || pct === undefined) return null;
  const score = t("scorePct", { pct: Number(pct) });
  if (criticalFailed) return <Badge tone="danger">{t("scoreCritical", { score })}</Badge>;
  return passed ? (
    <Badge tone="success">{t("scorePassed", { score })}</Badge>
  ) : (
    <Badge tone="danger">{t("scoreFailed", { score })}</Badge>
  );
}
