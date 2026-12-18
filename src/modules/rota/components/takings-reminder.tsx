import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { ArrowRight, PoundSterling } from "lucide-react";
import { FeatureCard } from "@/components/ui/feature-card";
import { createClient } from "@/lib/supabase/server";
import type { Workspace } from "@/core/tenancy";
import { addDays, formatDate, londonToday } from "@/core/time";

/**
 * Today card for takings managers: shown only when yesterday has no takings at this
 * site from any source. A failed query shows nothing (it is a reminder, not a check).
 */
export async function TakingsReminder({
  ws,
  locationId,
  siteName,
}: {
  ws: Workspace;
  locationId: string;
  siteName: string;
}) {
  const yesterday = addDays(londonToday(), -1);
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("sales_records")
    .select("id", { count: "exact", head: true })
    .eq("organisation_id", ws.organisation.id)
    .eq("location_id", locationId)
    .eq("day", yesterday);
  if (error || count === null || count > 0) return null;
  const t = await getTranslations("takings");
  const week = addDays(yesterday, -((new Date(`${yesterday}T12:00:00Z`).getUTCDay() + 6) % 7));
  return (
    <FeatureCard strip={4} icon={<PoundSterling />} title={t("reminderTitle")}>
      <div className="flex flex-col gap-2 text-sm">
        <p>{t("reminderBody", { day: formatDate(yesterday), site: siteName })}</p>
        <Link
          href={`/app/${ws.organisation.slug}/rota/takings?week=${week}`}
          className="text-cta inline-flex min-h-11 items-center gap-1.5 text-sm font-bold hover:underline"
        >
          {t("reminderLink")}
          <ArrowRight aria-hidden className="size-4" />
        </Link>
      </div>
    </FeatureCard>
  );
}
