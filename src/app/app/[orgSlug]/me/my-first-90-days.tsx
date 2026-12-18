import { getTranslations } from "next-intl/server";
import { CheckCircle2, Circle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import type { Workspace } from "@/core/tenancy";
import { formatDate } from "@/core/time";

/**
 * "Your first 90 days" for the person themselves: their buddy and the dates of their four
 * check-ins, done or not. ns_my_plan never returns ratings, notes or signs; it returns nothing
 * outside the first 90 days, so the card hides itself then.
 */
export async function MyFirst90Days({ ws }: { ws: Workspace }) {
  if (!ws.enabledModules.has("staff")) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("ns_my_plan", { p_org: ws.organisation.id });
  if (!data?.length) return null;
  const t = await getTranslations("me.first90");
  const buddy = data[0]?.buddy_name;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-sm">{buddy ? t("buddy", { name: buddy }) : t("noBuddy")}</p>
        <ul className="flex flex-col gap-2">
          {data.map((r) => (
            <li key={r.day} className="flex items-center gap-2 text-sm">
              {r.done ? (
                <CheckCircle2 className="text-success size-5" aria-hidden />
              ) : (
                <Circle className="text-muted-foreground size-5" aria-hidden />
              )}
              <span>
                {r.done
                  ? t("done", { day: r.day, date: formatDate(r.due_on) })
                  : t("due", { day: r.day, date: formatDate(r.due_on) })}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
