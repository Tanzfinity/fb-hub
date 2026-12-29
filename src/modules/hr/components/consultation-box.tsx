import { useTranslations } from "next-intl";
import { Alert } from "@/components/ui/feedback";
import { ActionRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatDate } from "@/core/time";
import { consultation, ruleOn, warnings, type ChangePlan } from "../changes";

/**
 * What the law asks before redundancies, with its source. It says what is missing or too early, and
 * never that a dismissal can go ahead.
 */
export function ConsultationBox({ plan }: { plan: ChangePlan }) {
  const t = useTranslations("hr.changes.law");
  const rule = ruleOn(plan.rules, { today: plan.today, first: plan.first_on });
  if (!rule) return null;
  const counts = { here: plan.people_here, whole: plan.people_whole, starts: plan.starts_on };
  const c = consultation(rule, counts);
  const rpsDone = plan.steps.some((s) => s.key === "rps" && s.done);
  const wrong = warnings(rule, { ...counts, first: plan.first_on, today: plan.today }).filter(
    (w) => !(w === "rpsLate" && rpsDone),
  );
  const next = plan.rules.find((r) => r.from > plan.today && !r.exact);
  const sources = [...new Set(plan.rules.map((r) => r.source))];
  return (
    <TintBox heading="h2" tone="cream" title={t("title")}>
      <OpenRows>
        {c ? (
          <>
            <ActionRow
              title={c.days ? t("days", { days: c.days }) : t("noDays")}
              meta={c.days ? t("daysHint", { n: c.days }) : t("noDaysHint", { least: rule.least })}
            />
            {c.days ? <ActionRow title={t("rps", { days: c.days })} meta={t("rpsHint")} /> : null}
            {c.earliest ? (
              <ActionRow
                title={t("earliest", { date: formatDate(c.earliest) })}
                meta={t("earliestHint", { days: c.days ?? 0 })}
              />
            ) : null}
            {c.wholeUnknown ? (
              <ActionRow title={t("wholeUnknown")} meta={t("wholeUnknownHint")} />
            ) : null}
          </>
        ) : (
          <p className="text-muted-foreground px-5 py-3">{t("noNumber")}</p>
        )}
        {next && next !== rule ? <ActionRow title={t("coming")} meta={t("comingHint")} /> : null}
        {wrong.length ? (
          <div className="flex flex-col gap-2 px-5 py-3">
            {wrong.map((w) => (
              <Alert key={w} tone="warning" live={false}>
                {t(`wrong.${w}`)}
              </Alert>
            ))}
          </div>
        ) : null}
        <div className="flex flex-col gap-1 px-5 py-3 text-sm">
          <p className="font-semibold">{t("solicitor")}</p>
          <p className="text-muted-foreground">
            {t("source", { date: formatDate(rule.checked_on) })}{" "}
            {sources.map((s, i) => (
              <span key={s}>
                {i ? ", " : ""}
                <a
                  href={s}
                  target="_blank"
                  rel="noreferrer"
                  className="text-accent-text font-semibold underline"
                >
                  {new URL(s).hostname.replace(/^www\./, "")}
                </a>
              </span>
            ))}
          </p>
        </div>
      </OpenRows>
    </TintBox>
  );
}
