import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { AutoSubmitSelect } from "@/components/forms/auto-submit-select";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Label } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { ActionRow, BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { can, getWorkspace } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { cashTotals, lowestWeek } from "@/modules/finance/cash-flow";
import { loadCashFlow } from "@/modules/finance/cash-load";
import { PLAN_KINDS } from "@/modules/finance/cash-schemas";
import { planIsOver, type CashFlow, type CashPlan } from "@/modules/finance/cash-setup";
import {
  heldNotes,
  cashStory,
  GAP_STEP,
  gapHref,
  gapLink,
  gapWords,
  moveName,
  scenarios,
  weeksOf,
} from "@/modules/finance/cash-words";
import { CashChart } from "@/modules/finance/components/cash-chart";
import { CashWeeks } from "@/modules/finance/components/cash-weeks";
import {
  BalanceForm,
  EndPlanForm,
  ExpectForm,
  PlanForm,
  TickForm,
} from "@/modules/finance/components/cash-forms";
import { Answer } from "@/modules/finance/components/dash/headline";
import { SendsUnread } from "@/modules/finance/components/bills-in-xero";
import { CashSwitch } from "@/modules/finance/components/cash-switch";
import { DownloadMenu } from "@/modules/finance/components/download-menu";
import { pounds, signedPounds } from "@/modules/finance/dash-words";
import { loadSetup } from "@/modules/finance/data";
import { monthOptions } from "@/modules/finance/months";
import { cashGate } from "@/modules/finance/open";
import type { Say } from "@/modules/finance/pl-words";
import { loadSends } from "@/modules/finance/send-load";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.cash");
  return { title: t("title") };
}

/** The bank for the next 13 weeks: one answer, the weeks, and what the business can say about them. */
export default async function CashFlowPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/cash-flow">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const tf = (await getTranslations("finance")) as unknown as Say;
  const t = await getTranslations("finance.cash");
  const tc = await getTranslations("common");
  const slug = ws.organisation.slug;
  const finance = `/app/${slug}/finance`;
  const base = `${finance}/cash-flow`;
  const gate = await cashGate(ws, { title: t("title"), next: base });
  if (gate) return gate;

  const [flow, setup, sends] = await Promise.all([
    loadCashFlow(ws, sp.company),
    loadSetup(ws),
    loadSends(ws, null),
  ]);
  const several = (flow?.companies.length ?? 0) > 1;
  const query = (over: Record<string, string>) => {
    const q = new URLSearchParams({
      ...(several && flow?.company_id ? { company: flow.company_id } : {}),
      ...over,
    }).toString();
    return q ? `?${q}` : "";
  };
  const here = `${base}${query({})}`;
  const plan = flow?.plans.find((p) => p.id === sp.plan);
  const adding = sp.new === "plan" || sp.new === "balance" ? sp.new : null;
  const kind = PLAN_KINDS.find((k) => k === sp.kind);
  const cancel = (
    <Button asChild variant="secondary" size="lg">
      <Link href={here}>{tc("cancel")}</Link>
    </Button>
  );
  const form = adding ?? (plan ? "plan" : null);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={
          flow?.balance
            ? t("description", { day: formatDate(flow.balance.on_day) })
            : t("descriptionNone")
        }
        actions={
          flow?.balance && !form ? (
            <>
              <Button asChild variant="secondary" size="lg">
                <Link href={`${base}${query({ new: "plan" })}`}>{t("addPlan")}</Link>
              </Button>
              <Button asChild size="lg">
                <Link href={`${base}${query({ new: "balance" })}`}>{t("newBalance")}</Link>
              </Button>
            </>
          ) : undefined
        }
      />
      {flow?.balance && !form ? (
        <Top flow={flow} t={tf} links={{ base: finance, setup: `${base}/setup${query({})}` }} />
      ) : null}
      <FinanceTabs ws={ws} />
      <div>
        <CashSwitch ws={ws} setup={setup} at="cash" />
      </div>
      {flow && several ? (
        <form method="get" className="flex max-w-sm flex-col gap-2">
          <Label htmlFor="cash-company">{t("company")}</Label>
          <AutoSubmitSelect id="cash-company" name="company" defaultValue={flow.company_id ?? ""}>
            {flow.companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </AutoSubmitSelect>
        </form>
      ) : null}

      {!flow ? <Alert tone="warning">{tf("busy")}</Alert> : null}
      {form ? null : <SendsUnread sends={sends} />}
      {flow && form === "balance" && flow.accounts.length && !flow.to_sort.length ? (
        <TintBox heading="h2" tone="mauve" title={t("newBalance")}>
          <BoxBody>
            <BalanceForm
              orgSlug={slug}
              company={flow.company_id!}
              accounts={flow.accounts}
              today={flow.today}
              cancel={cancel}
            />
          </BoxBody>
        </TintBox>
      ) : null}
      {flow?.company_id && form === "plan" ? (
        <TintBox
          heading="h2"
          tone="mauve"
          title={plan ? t("plans.editTitle", { name: plan.name }) : t("plans.newTitle")}
        >
          <BoxBody>
            <PlanForm
              key={plan?.id ?? "new"}
              orgSlug={slug}
              company={flow.company_id}
              plan={plan}
              kind={kind}
              today={flow.today}
              months={monthOptions(flow.today, 6, 6)}
              cancel={cancel}
            />
          </BoxBody>
          {plan ? (
            <OpenRows>
              <OpenRow title={t("plans.remove")}>
                <EndPlanForm orgSlug={slug} company={flow.company_id} id={plan.id} />
              </OpenRow>
            </OpenRows>
          ) : null}
        </TintBox>
      ) : null}
      {flow?.to_sort.length ? (
        <TintBox heading="h2" tone="mauve" title={t("sort.title")}>
          <BoxBody>
            <p className="max-w-3xl">{t("sort.body", { names: flow.to_sort.join(", ") })}</p>
            {can(ws, "finance.manage") ? (
              <Button asChild size="lg" className="self-start">
                <Link href={`${finance}/setup/accounts`}>{t("sort.action")}</Link>
              </Button>
            ) : (
              <p className="max-w-3xl">{t("sort.ask")}</p>
            )}
          </BoxBody>
        </TintBox>
      ) : flow && !flow.balance && form !== "balance" ? (
        <TintBox heading="h2" tone="mauve" title={t("start.title")}>
          <BoxBody>
            <p className="max-w-3xl">{t("start.body")}</p>
            <Button asChild size="lg" className="self-start">
              <Link href={`${base}/setup${query({})}`}>{t("start.action")}</Link>
            </Button>
          </BoxBody>
        </TintBox>
      ) : null}
      {flow?.balance && !form ? (
        <Forecast
          flow={flow}
          t={tf}
          slug={slug}
          words={{ open: tc("openRow"), close: tc("closeRow") }}
          links={{
            base: finance,
            payments: setup.settings.payments_from !== null,
            events: ws.enabledModules.has("events") && can(ws, "events.view"),
            manages: can(ws, "finance.manage"),
          }}
          setupHref={(step) => `${base}/setup${query({ step })}#${step}`}
          planHref={(id) => `${base}${query({ plan: id })}`}
          addPlan={`${base}${query({ new: "plan" })}`}
          download={
            <DownloadMenu atRight href={`${base}/download${query({})}`} name={t("title")} />
          }
        />
      ) : null}
      <p className="text-muted-foreground text-sm">
        {t("foot")}{" "}
        {flow?.balance ? (
          <Link
            href={`${base}/setup${query({})}`}
            className="text-accent-text inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
          >
            {t("setup.change")}
          </Link>
        ) : null}
      </p>
    </div>
  );
}

function Top({
  flow,
  t,
  links,
}: {
  flow: CashFlow;
  t: Say;
  links: { base: string; setup: string };
}) {
  const story = cashStory(t, flow, weeksOf(flow));
  return (
    <Answer
      {...story}
      figures={story.figures.map((f) =>
        f.key === "lowest"
          ? { ...f, href: `#week-${lowestWeek(weeksOf(flow)).start}` }
          : f.key === "spend" && flow.settings.lowest_pence === null
            ? { ...f, href: links.setup }
            : f,
      )}
    />
  );
}

function Forecast({
  flow,
  t,
  slug,
  words,
  links,
  setupHref,
  planHref,
  addPlan,
  download,
}: {
  flow: CashFlow;
  t: Say;
  slug: string;
  words: { open: string; close: string };
  links: { base: string; payments: boolean; events: boolean; manages: boolean };
  setupHref: (step: string) => string;
  planHref: (id: string) => string;
  addPlan: string;
  download: React.ReactNode;
}) {
  const weeks = weeksOf(flow);
  const low = lowestWeek(weeks);
  const minimum = flow.settings.lowest_pence;
  const tips = flow.settings.tips_owed_pence !== null;
  const waiting = flow.moves.filter((m) => m.state !== "ahead" && m.state !== "left" && m.item_key);
  const totals = cashTotals(weeks);
  const company = flow.company_id!;
  const held = heldNotes(t, flow);
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,8fr)_minmax(0,5fr)] lg:items-start">
      <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-5">
        <TintBox
          heading="h2"
          tone="mauve"
          className="order-2 lg:order-none"
          title={t("cash.chart.title")}
          count={t("cash.chart.count")}
        >
          <CashChart
            weeks={weeks}
            lowest={low.start}
            minimum={minimum}
            short={(d) => formatDate(d).slice(0, 5)}
            day={formatDate}
            format={pounds}
            labels={{
              yours: t("cash.chart.yours"),
              guests: t(tips ? "cash.chart.guestsTips" : "cash.chart.guests"),
              minimum: minimum === null ? "" : t("cash.chart.minimum", { amount: pounds(minimum) }),
              low: t("cash.chart.low"),
              toggle: t("cash.chart.toggle"),
              caption: t("cash.chart.title"),
              week: t("cash.chart.week"),
              total: t("cash.chart.total"),
              words: (w) =>
                t("cash.chart.words", {
                  week: formatDate(w.start),
                  total: pounds(w.close),
                  held: pounds(w.held),
                }),
            }}
          />
        </TintBox>
        <TintBox
          heading="h2"
          tone="cream"
          className="order-4 lg:order-none"
          title={t("cash.weeks.title")}
          count={<span className="max-lg:hidden">{t("cash.weeks.count")}</span>}
          action={download}
        >
          <CashWeeks
            t={t}
            words={words}
            weeks={weeks}
            lowest={low.start}
            minimum={minimum}
            links={links}
          />
        </TintBox>
        <Plans
          className="order-6 lg:order-none"
          plans={flow.plans}
          t={t}
          today={flow.today}
          href={planHref}
          add={addPlan}
          addWords={t("cash.addPlan")}
        />
      </div>
      <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-5">
        {waiting.length ? (
          <TintBox
            heading="h2"
            tone="peach"
            className="order-1 lg:order-none"
            title={t("cash.ask.title")}
            count={t("cash.ask.count")}
            description={t("cash.ask.body")}
          >
            <OpenRows>
              {waiting.map((m) => {
                const name = moveName(t, m);
                return (
                  <ActionRow
                    key={`${m.item_key} ${m.due_on}`}
                    title={name}
                    meta={t(m.pence > 0 ? "cash.ask.dueIn" : "cash.ask.due", {
                      day: formatDate(m.due_on),
                      amount: formatPence(Math.abs(m.pence)),
                    })}
                    word={m.state === "kept" ? t("cash.ask.kept") : undefined}
                  >
                    <TickForm
                      orgSlug={slug}
                      company={company}
                      itemKey={m.item_key!}
                      due={m.due_on}
                      name={name}
                      kept={m.state === "kept"}
                      comesIn={m.pence > 0}
                    />
                  </ActionRow>
                );
              })}
            </OpenRows>
          </TintBox>
        ) : null}
        {flow.gaps.length || held.length ? (
          <TintBox
            id="missing"
            heading="h2"
            tone="cream"
            className="order-3 lg:order-none"
            title={t("cash.missing.title")}
            count={flow.gaps.length + held.length}
          >
            <ul className="divide-border border-border divide-y border-t">
              {held.map((words, i) => (
                <li key={words} className="px-5 py-2.5">
                  <p>{words}</p>
                  {i === held.length - 1 ? (
                    <Link
                      href={`${links.base}/money-held`}
                      className="text-accent-text inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
                    >
                      {t("cash.setup.tips.open")}
                    </Link>
                  ) : null}
                </li>
              ))}
              {flow.gaps.map((g, i) => {
                const page = gapHref(g.gap, links.base, links.manages);
                const href = page ?? (GAP_STEP[g.gap] && setupHref(GAP_STEP[g.gap]));
                return (
                  <li key={i} className="px-5 py-2.5">
                    <p>{gapWords(t, g)}</p>
                    {href ? (
                      <Link
                        href={href}
                        className="text-accent-text inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
                      >
                        {t(`cash.missing.${gapLink(page)}`)}
                        <span className="sr-only">: {gapWords(t, g)}</span>
                      </Link>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </TintBox>
        ) : null}
        {flow.late.length ? (
          <TintBox
            heading="h2"
            tone="peach"
            className="order-3 lg:order-none"
            title={t("cash.late.title")}
            count={t("cash.late.count", { n: flow.late.length })}
            description={t("cash.late.body")}
          >
            <OpenRows>
              {flow.late.map((i) => (
                <OpenRow
                  key={i.id}
                  phoneFit
                  title={`${t("cash.move.invoice", { number: i.number })}, ${formatPence(i.pence)}`}
                  meta={t("cash.late.due", { day: formatDate(i.due_on) })}
                  word={
                    i.on_day
                      ? t("cash.late.expected", { day: formatDate(i.on_day) })
                      : t("cash.late.notCounted")
                  }
                >
                  <ExpectForm orgSlug={slug} invoice={i.id} on={i.on_day} today={flow.today} />
                </OpenRow>
              ))}
            </OpenRows>
          </TintBox>
        ) : null}
        <TintBox
          heading="h2"
          tone="peach"
          className="order-5 lg:order-none"
          title={t("cash.if.title")}
          count={t("cash.if.count")}
        >
          <OpenRows>
            {scenarios(t, flow).map((s) => (
              <ActionRow
                key={s.key}
                phoneFit
                title={s.title}
                meta={s.words || undefined}
                word={s.result}
                alert={s.bad}
              />
            ))}
          </OpenRows>
        </TintBox>
        <TintBox
          heading="h2"
          tone="cream"
          className="order-5 lg:order-none"
          title={t("cash.totals.title")}
        >
          <FactRows
            phoneFit
            facts={[
              { label: t("cash.totals.running"), value: signedPounds(totals.running) },
              totals.purchases !== 0 && {
                label: t("cash.totals.purchases"),
                value: signedPounds(totals.purchases),
              },
              {
                label: (
                  <>
                    <span className="font-semibold">{t("cash.totals.free")}</span>
                    <span className="text-muted-foreground block text-sm">
                      {t("cash.totals.freeNote")}
                    </span>
                  </>
                ),
                value: signedPounds(totals.free),
              },
              totals.loans !== 0 && {
                label: t("cash.totals.loans"),
                value: signedPounds(totals.loans),
              },
              totals.owner !== 0 && {
                label: t("cash.totals.owner"),
                value: signedPounds(totals.owner),
              },
              { label: t("cash.totals.change"), value: signedPounds(totals.change) },
            ]}
          />
        </TintBox>
        {flow.last ? <LastForecast last={flow.last} t={t} /> : null}
      </div>
    </div>
  );
}

function LastForecast({ last, t }: { last: NonNullable<CashFlow["last"]>; t: Say }) {
  const by = last.entered - last.expected;
  return (
    <TintBox
      heading="h2"
      tone="mauve"
      className="order-5 lg:order-none"
      title={t("cash.last.title")}
      count={t("cash.last.count")}
    >
      <FactRows
        phoneFit
        facts={[
          {
            label: (
              <>
                {t("cash.last.expected", { day: formatDate(last.on_day) })}
                <span className="text-muted-foreground block text-sm">
                  {t("cash.last.made", { day: formatDate(last.made_on) })}
                </span>
              </>
            ),
            value: pounds(last.expected),
          },
          { label: t("cash.last.entered"), value: pounds(last.entered) },
          {
            label: t("cash.last.difference"),
            value:
              Math.abs(by) < 50
                ? t("cash.last.same")
                : t(by > 0 ? "cash.last.more" : "cash.last.less", { amount: pounds(Math.abs(by)) }),
          },
        ]}
      />
    </TintBox>
  );
}

function Plans({
  plans,
  t,
  today,
  href,
  add,
  addWords,
  className,
}: {
  plans: CashPlan[];
  t: Say;
  today: string;
  href: (id: string) => string;
  add: string;
  addWords: string;
  className?: string;
}) {
  const sorted = [...plans].sort(
    (a, b) => Number(planIsOver(a, today)) - Number(planIsOver(b, today)),
  );
  return (
    <TintBox
      id="plans"
      heading="h2"
      tone="mauve"
      className={className}
      title={t("cash.plans.title")}
      count={t("cash.plans.count", { n: plans.length })}
      description={plans.length ? t("cash.plans.body") : undefined}
      action={
        <Link
          href={add}
          className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
        >
          {addWords}
        </Link>
      }
    >
      {plans.length ? (
        <OpenRows>
          {sorted.map((p) => (
            <ActionRow
              key={p.id}
              phoneFit
              title={
                <Link
                  href={href(p.id)}
                  className="relative underline underline-offset-4 before:absolute before:-inset-x-1 before:-inset-y-2.5"
                >
                  {p.name}
                </Link>
              }
              meta={[
                t(`cash.plans.kinds.${p.kind}`),
                [
                  t(`cash.plans.when.${p.repeats}`, { day: formatDate(p.first_on) }),
                  p.last_on && t("cash.plans.until", { day: formatDate(p.last_on) }),
                ]
                  .filter(Boolean)
                  .join(" "),
                planIsOver(p, today) && t("cash.plans.over"),
              ]
                .filter(Boolean)
                .join(". ")}
              word={t(p.money_in ? "cash.plans.in" : "cash.plans.out", {
                amount: formatPence(p.amount_pence),
              })}
            />
          ))}
        </OpenRows>
      ) : (
        <BoxBody>
          <p>{t("cash.plans.none")}</p>
        </BoxBody>
      )}
    </TintBox>
  );
}
