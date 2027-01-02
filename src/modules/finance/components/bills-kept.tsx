import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import type { Workspace } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import type { KeptBills } from "../link-money";

const WORDS = { new: "kept", owed: "keptOwed", capex: "keptCapex" } as const;

/**
 * Above the form for a new bill: whose bills can't be typed here, and why. The database refuses them as well. Above the
 * bills to pay and the purchases: that those are not among them.
 */
export async function BillsKept({ ws, at = "new" }: { ws: Workspace; at?: keyof typeof WORDS }) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_bills_kept", { p_org: ws.organisation.id });
  const t = await getTranslations("finance.links.money");
  // not there before its migration is; and not to know is no reason to take the form away: the database refuses such a bill and says why
  if (error && (at === "new" || error.code === "PGRST202")) return null;
  // but a list or a total is never without them unsaid
  if (error)
    return (
      <Alert tone="warning" live={false}>
        {t("keptUnknown")}
      </Alert>
    );
  const kept = data as unknown as KeptBills[];
  if (!kept.length) return null;
  return (
    <Alert tone="info" live={false} title={t("keptTitle")}>
      {kept.map((k) => (
        <p key={k.company}>{t(WORDS[at], { company: k.name, day: formatDate(k.from) })}</p>
      ))}
    </Alert>
  );
}
