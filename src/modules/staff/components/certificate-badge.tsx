import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/feedback";
import type { CertificateStatus } from "../certificates";

const TONE = {
  valid: "success",
  expiring: "warning",
  expired: "danger",
  no_expiry: "neutral",
} as const;

export async function CertificateBadge({ status }: { status: CertificateStatus }) {
  const t = await getTranslations("staff.certificates.status");
  return <Badge tone={TONE[status]}>{t(status)}</Badge>;
}
