import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/feedback";
import type { SupplierStatus } from "../../suppliers/rules";

const TONE = {
  approved: "success",
  conditional: "warning",
  suspended: "danger",
  not_assessed: "neutral",
} as const;

export async function SupplierStatusBadge({ status }: { status: SupplierStatus }) {
  const t = await getTranslations("foodSafety.suppliers.statuses");
  return <Badge tone={TONE[status]}>{t(status)}</Badge>;
}
