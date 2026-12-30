import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import { FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { can, type Workspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import type { StarterSteps } from "../hiring/shared";
import { PaperCheck } from "./components";

type Starter = StarterSteps & {
  starter: boolean;
  mine: boolean;
  list: { id: string; at: string }[];
};

/** On a new starter's profile, for HR only: how far their first papers are, and the ones to check. */
export async function StarterBox({ ws, membershipId }: { ws: Workspace; membershipId: string }) {
  if (!ws.enabledModules.has("hr_pay") || !can(ws, "hr.view") || !twoStepOk(ws)) return null;
  const t = await getTranslations("hr.starter");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hr_starter", { p_membership: membershipId });
  // P0002: HR at another property. The boxes beside this one say so.
  if (error?.code === "P0002") return null;
  if (error || !data) return <Alert tone="danger">{t("failed")}</Alert>;
  const s = data as unknown as Starter;
  if (!s.starter && !s.list.length) return null;
  const today = londonToday();
  return (
    <TintBox heading="h2" tone="peach" title={t("box.title")} count={s.list.length || undefined}>
      <FactRows
        phoneFit
        facts={[
          { label: t("box.details"), value: t(s.details ? "done" : "toDo") },
          {
            label: t("box.check"),
            value: t(s.checked ? "box.isRecorded" : "box.notRecorded"),
            alert: !s.checked,
          },
          { label: t("box.contractTitle"), value: t(`box.contract.${s.contract ?? "none"}`) },
        ]}
      />
      {s.list.length ? (
        <OpenRows>
          {s.list.map((p, i) => {
            const label = t("box.paper", { n: i + 1 });
            return (
              <OpenRow
                key={p.id}
                title={label}
                meta={t("box.sentOn", { date: formatDate(p.at) })}
                word={t("box.toCheck")}
              >
                <PaperCheck
                  orgSlug={ws.organisation.slug}
                  id={p.id}
                  label={label}
                  today={today}
                  mine={s.mine}
                />
              </OpenRow>
            );
          })}
        </OpenRows>
      ) : null}
    </TintBox>
  );
}
