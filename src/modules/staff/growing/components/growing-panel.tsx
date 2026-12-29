import { getTranslations } from "next-intl/server";
import { BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatClock, formatDate, londonToday } from "@/core/time";
import type { Growing } from "../types";
import { ownGoals, sortTalks } from "../words";
import { DevelopmentBox } from "./development-box";
import { AddGoal, GoalRow } from "./goal-rows";
import { FeedbackBox, PlansBox, StartImprovement, TalksBox } from "./talks";

/**
 * One person's goals, one-to-ones, figures and plan. The person ("For me") and their managers get the
 * same boxes with the same words in them; HR reads improvement plans, and everything after somebody left.
 */
export async function GrowingPanel({
  slug,
  person,
  growing: g,
}: {
  slug: string;
  person: string;
  growing: Growing;
}) {
  const t = await getTranslations("hr.growing");
  const self = g.side === "self";
  const { open, shared, closed, needHelp } = ownGoals(g);
  const { next, plans: written } = sortTalks(g.meetings);
  const running = written.some((m) => (m.ends_on ?? "") >= londonToday());
  const owner = self ? t("myGoal") : t("theirGoal", { name: g.name });
  const props = { slug, person, growing: g };
  const plans = <PlansBox slug={slug} growing={g} owner={owner} />;
  // HR, somebody at work: improvement plans and nothing else.
  if (g.side === "hr" && !g.left)
    return <div className="flex max-w-4xl flex-col gap-6">{plans}</div>;

  const steps = g.development?.steps.filter((s) => s.state === "planned").length ?? 0;
  const facts = [
    {
      label: t("goals"),
      value: String(open.length),
      line: needHelp ? t("needHelp", { n: needHelp }) : null,
    },
    {
      label: t("nextTalk"),
      value: next ? formatDate(next.planned_at) : t("notPlanned"),
      line: next ? t("withAt", { name: next.by_name, time: formatClock(next.planned_at) }) : null,
    },
    { label: t("nextSteps"), value: String(steps), line: null },
    g.six_months_on
      ? {
          label: t("sixMonths"),
          value: formatDate(g.six_months_on),
          line: self ? null : t("sixMonthsLine"),
        }
      : null,
  ].filter((f) => f !== null);

  return (
    <div className="flex flex-col gap-6">
      {g.left ? null : (
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {facts.map((f) => (
            <div
              key={f.label}
              data-raised="cream"
              className="border-border bg-surface min-w-0 rounded-(--radius-box) border px-4 py-3"
            >
              <dt className="text-sm font-semibold">{f.label}</dt>
              <dd className="text-xl font-bold break-words tabular-nums">{f.value}</dd>
              {f.line ? <dd className="text-muted-foreground text-sm">{f.line}</dd> : null}
            </div>
          ))}
        </dl>
      )}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-6">
          <TintBox
            heading="h2"
            tone="peach"
            title={t(self ? "myGoals" : "goals")}
            count={open.length}
          >
            {!open.length && !shared.length ? (
              <BoxBody className="text-muted-foreground">{t("noGoals")}</BoxBody>
            ) : null}
            <OpenRows>
              {[...open, ...shared].map((x) => (
                <GoalRow key={x.id} slug={slug} goal={x} owner={owner} />
              ))}
              {closed.length ? (
                <OpenRow title={t("closedGoals", { n: closed.length })} flush>
                  {closed.map((x) => (
                    <GoalRow key={x.id} slug={slug} goal={x} owner={owner} />
                  ))}
                </OpenRow>
              ) : null}
              {g.side === "hr" ? null : (
                <AddGoal
                  slug={slug}
                  person={person}
                  supports={shared.map((x) => ({ id: x.id, title: x.title }))}
                />
              )}
            </OpenRows>
          </TintBox>
          <DevelopmentBox {...props} />
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <TalksBox {...props} />
          {plans}
          <FeedbackBox {...props} />
          {g.figures ? (
            <TintBox
              heading="h2"
              tone="peach"
              title={t("figures")}
              count={t("figuresFor", { position: g.figures.position })}
              description={t("figuresDays", {
                from: formatDate(g.figures.from),
                to: formatDate(g.figures.to),
              })}
            >
              <FactRows
                phoneFit
                facts={g.figures.items.map((f) => ({
                  label: f.now
                    ? t("figureToday", { name: t(`figureNames.${f.key}`) })
                    : t(`figureNames.${f.key}`),
                  value:
                    f.of === null ? t("noRecords") : t("ofAll", { done: f.done ?? 0, of: f.of }),
                }))}
              />
              <BoxBody className="text-muted-foreground text-sm">
                {t(self ? "figuresMe" : "figuresNote", { name: g.name })}
              </BoxBody>
            </TintBox>
          ) : null}
        </div>
      </div>
      {g.side === "manager" && !running ? <StartImprovement slug={slug} person={person} /> : null}
      <p className="text-muted-foreground max-w-3xl text-sm">
        {t(self ? "readersMe" : "readers", {
          months: g.keep_months,
          shared: String(g.share_one_to_ones),
        })}
      </p>
    </div>
  );
}
