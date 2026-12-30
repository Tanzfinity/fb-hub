import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { CalendarCheck, TrendingDown, Users } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHead,
} from "@/components/ui/data-table";
import { Alert, Skeleton } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import { BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { StatTile, StatTileRow } from "@/components/ui/stat-tile";
import { TableScroll } from "@/components/ui/table-scroll";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { can, type Workspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate, londonToday } from "@/core/time";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { formatMonth } from "@/modules/finance/months";
import { getHrWorkspace } from "@/modules/hr/access";
import { PlanHeader } from "@/modules/hr/components/plan-header";
import { weekOf, type CostMonth, type Plan } from "@/modules/hr/headcount";
import { addHrGoal } from "@/modules/hr/plan-actions";
import { GoalRow } from "@/modules/staff/growing/components/goal-rows";
import type { Goal } from "@/modules/staff/growing/types";
import { turnover } from "@/modules/staff/turnover";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.plan.titles");
  return { title: t("trends") };
}

/** HR's goals, and thirteen months of people, hours and sick days. Staff cost only for whoever manages pay. */
export default async function HrPlanPage({ params }: PageProps<"/app/[orgSlug]/staff/hr-plan">) {
  const { orgSlug } = await params;
  const ws = await getHrWorkspace(orgSlug);
  const t = await getTranslations("hr.plan");
  const slug = ws.organisation.slug;
  const header = <PlanHeader ws={ws} page="trends" />;
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        {header}
        <MfaRequired next={`/app/${slug}/staff/hr-plan`} />
      </div>
    );
  const supabase = await createClient();
  const { data } = await loaded(supabase.rpc("hr_plan", { p_org: ws.organisation.id }));
  const plan = data as unknown as Plan<Goal>;
  return (
    <div className="flex flex-col gap-6">
      {header}
      <Goals slug={slug} plan={plan} />
      <Figures plan={plan} />
      <Months plan={plan} />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <Reasons plan={plan} />
        {can(ws, "pay.manage") ? (
          <Suspense fallback={<Skeleton className="h-64" />}>
            <Cost ws={ws} />
          </Suspense>
        ) : null}
      </div>
      <p className="text-muted-foreground max-w-3xl text-sm">
        {t(plan.whole ? "covers.whole" : "covers.part")}
      </p>
    </div>
  );
}

async function Goals({ slug, plan }: { slug: string; plan: Plan<Goal> }) {
  const t = await getTranslations("hr.plan.goals");
  return (
    <TintBox
      heading="h2"
      tone="peach"
      title={t("title")}
      count={plan.goals.length || undefined}
      description={t("hint")}
    >
      <OpenRows>
        {plan.goals.map((g) => (
          <GoalRow key={g.id} slug={slug} goal={g} owner="" />
        ))}
        {plan.goals.length || plan.whole ? null : (
          <p className="text-muted-foreground px-5 py-4">{t("none")}</p>
        )}
        {plan.whole ? (
          <OpenRow title={t("add")} openLabel={t("addWord")}>
            <ActionForm action={addHrGoal} className="md:max-w-3xl">
              <input type="hidden" name="orgSlug" value={slug} />
              <Field id="hr-goal" label={t("goal")} hint={t("noNames")}>
                <Input name="title" required minLength={3} maxLength={200} />
              </Field>
              <Field id="hr-goal-due" label={t("due")}>
                <Input type="date" name="due" min={londonToday()} />
              </Field>
              <SubmitButton className="self-start max-md:w-full">{t("add")}</SubmitButton>
            </ActionForm>
          </OpenRow>
        ) : null}
      </OpenRows>
    </TintBox>
  );
}

async function Figures({ plan }: { plan: Plan<Goal> }) {
  const t = await getTranslations("hr.plan.figures");
  const { rate } = turnover(plan.year);
  const now = plan.months.at(-1)!;
  return (
    <Card>
      <StatTileRow>
        <StatTile
          icon={Users}
          label={t("people")}
          value={now.people}
          period={t("today")}
          footnote={t("lastYear", { n: plan.year.start })}
        />
        <StatTile
          icon={TrendingDown}
          label={t("turnover")}
          value={rate === null ? t("tooFew") : `${rate}%`}
          period={t("since", { date: formatDate(plan.year.from) })}
          footnote={t("leavers", { n: plan.year.leavers })}
        />
        {plan.filled ? (
          <StatTile
            icon={CalendarCheck}
            label={t("daysToFill")}
            value={plan.filled.n ? plan.filled.days : null}
            period={t("year")}
            footnote={t("filled", { n: plan.filled.n })}
          />
        ) : null}
      </StatTileRow>
    </Card>
  );
}

async function Months({ plan }: { plan: Plan<Goal> }) {
  const t = await getTranslations("hr.plan.months");
  const tc = await getTranslations("common");
  const num = "text-right tabular-nums";
  const months = [...plan.months].reverse();
  const none = months[0]!.no_hours;
  return (
    <TintBox heading="h2" tone="mauve" title={t("title")} description={t("hint")}>
      <TableScroll label={t("title")} className="border-border border-t">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("month")}</TableHead>
              <TableHead className="text-right">{t("people")}</TableHead>
              <TableHead className="text-right">{t("joined")}</TableHead>
              <TableHead className="text-right">{t("left")}</TableHead>
              <TableHead className="text-right">{t("contracted")}</TableHead>
              {plan.time ? <TableHead className="text-right">{t("worked")}</TableHead> : null}
              {plan.rota ? <TableHead className="text-right">{t("sick")}</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {months.map((m, i) => {
              const cell = (n: number | null) =>
                n === null ? (
                  <span className="text-muted-foreground">{m.few ? t("few") : tc("noData")}</span>
                ) : (
                  n.toLocaleString("en-GB")
                );
              return (
                <TableRow key={m.month}>
                  <TableRowHead className="whitespace-nowrap">
                    {i ? formatMonth(m.month) : t("soFar", { month: formatMonth(m.month) })}
                  </TableRowHead>
                  <TableCell className={num}>{m.people}</TableCell>
                  <TableCell className={num}>{m.joined}</TableCell>
                  <TableCell className={num}>{m.left}</TableCell>
                  <TableCell className={num}>{cell(m.contracted_hours)}</TableCell>
                  {plan.time ? (
                    <TableCell className={num}>
                      {cell(weekOf(m.worked_minutes, m.month, plan.today))}
                    </TableCell>
                  ) : null}
                  {plan.rota ? <TableCell className={num}>{cell(m.sick_days)}</TableCell> : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableScroll>
      <BoxBody className="text-muted-foreground gap-1 text-sm">
        {none ? <p>{t("noHours", { n: none })}</p> : null}
        <p>{t("notes")}</p>
      </BoxBody>
    </TintBox>
  );
}

async function Reasons({ plan }: { plan: Plan<Goal> }) {
  const t = await getTranslations("hr.plan.reasons");
  const tr = await getTranslations("settings.people.leavingReasons");
  const { left, rows, others } = plan.reasons;
  return (
    <TintBox heading="h2" tone="cream" title={t("title")} count={left || undefined}>
      {rows ? (
        <FactRows
          facts={[
            ...rows.map((r) => ({ label: tr(r.reason as "new_job"), value: r.n })),
            others ? { label: t("others"), value: others } : null,
          ]}
        />
      ) : (
        <BoxBody className="text-muted-foreground">{t(left ? "tooFew" : "none")}</BoxBody>
      )}
    </TintBox>
  );
}

async function Cost({ ws }: { ws: Workspace }) {
  const t = await getTranslations("hr.plan.cost");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hr_plan_cost", { p_org: ws.organisation.id });
  const months = error ? [] : [...(data as unknown as CostMonth[])].reverse();
  return (
    <TintBox heading="h2" tone="cream" title={t("title")} description={t("hint")}>
      {error ? (
        <BoxBody>
          <Alert tone="danger">{t("failed")}</Alert>
        </BoxBody>
      ) : months.every((m) => m.why === "none") ? (
        <BoxBody className="text-muted-foreground">{t("noneAtAll")}</BoxBody>
      ) : (
        <>
          <FactRows
            facts={months.map((m, i) => ({
              label: i ? formatMonth(m.month) : t("soFar", { month: formatMonth(m.month) }),
              value:
                m.pence === null ? (
                  <span className="text-muted-foreground font-normal">{t(`why.${m.why!}`)}</span>
                ) : (
                  `${formatPence(m.pence).replace(/\.00$/, "")}${m.unknown ? " *" : ""}`
                ),
            }))}
          />
          {months.some((m) => m.unknown) ? (
            <BoxBody className="text-muted-foreground text-sm">{t("unknown")}</BoxBody>
          ) : null}
        </>
      )}
    </TintBox>
  );
}
