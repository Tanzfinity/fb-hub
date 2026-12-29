import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { Cake } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { LoadProblem } from "@/components/load-problem";
import { upcomingBirthdays, withNames } from "@/core/birthdays";
import { listTeam } from "@/core/people";
import { formatDate, londonToday } from "@/core/time";
import type { Workspace } from "@/core/tenancy";

/**
 * Birthdays in the next fortnight, only for people who chose to share theirs
 * (day and month). Hidden when nobody has one coming up.
 */
export async function BirthdaysCard({ ws }: { ws: Workspace }) {
  const supabase = await createClient();
  const [{ data, error }, team] = await Promise.all([
    supabase
      .from("birthdays")
      .select("membership_id, birth_day, birth_month")
      .eq("organisation_id", ws.organisation.id),
    listTeam(ws),
  ]);
  if (error) return <LoadProblem part="part" />;
  const today = londonToday();
  const soon = withNames(
    upcomingBirthdays(data ?? [], today, 14),
    new Map(team.map((m) => [m.membershipId, m.name])),
  );
  if (!soon.length) return null;
  const t = await getTranslations("app.dashboard.birthdays");
  return (
    <Card>
      <CardHeader className="flex-row items-center gap-3">
        <span className="bg-neutral-tint text-foreground flex size-10 items-center justify-center rounded-full">
          <Cake className="text-primary size-5" aria-hidden />
        </span>
        <CardTitle>{t("title")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        <ul className="flex flex-col gap-1">
          {soon.map((b) => (
            <li key={b.membership_id} className="flex justify-between gap-2">
              <span className="truncate font-semibold">{b.name}</span>
              <span className="text-muted-foreground">
                {b.on === today ? t("today") : formatDate(b.on).slice(0, 5)}
              </span>
            </li>
          ))}
        </ul>
        <Link
          href={`/app/${ws.organisation.slug}/me`}
          className="text-primary inline-flex min-h-11 items-center self-start text-xs font-semibold hover:underline"
        >
          {t("shareYours")}
        </Link>
      </CardContent>
    </Card>
  );
}
