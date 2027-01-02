import "server-only";
import { getTranslations } from "next-intl/server";
import type { Workspace } from "@/core/tenancy";
import { addDays, formatDateTime, londonToday } from "@/core/time";
import type { ReportFile } from "@/lib/report-file/model";
import { loadSetup } from "@/modules/finance/data";
import { accountsWords, leftOutWords } from "@/modules/finance/accounts-words";
import { loadFromLink, loadLeftOut } from "@/modules/finance/link-figure-load";
import { loadPlan } from "@/modules/finance/budget-load";
import { planWords } from "@/modules/finance/budget-notes";
import { addMonths, formatMonth, monthOf, monthsBetween } from "@/modules/finance/months";
import type { Say } from "@/modules/finance/pl-words";
import { gapsOf, unenteredOf, unknownOf, type Part } from "@/modules/finance/profit-loss";
import {
  profitLossFindings,
  profitLossGlossary,
  profitLossSections,
  type FileInput,
} from "@/modules/finance/profit-loss-file";
import { loadView } from "@/modules/finance/profit-loss-load";
import type { FinanceSetup } from "@/modules/finance/setup";
import { reportBase, type BuildContext } from "./context";
import { ReportBusy } from "./covers";

/** The most months that the database reads at once, less one. */
const MOST = 12;

/**
 * The profit and loss as a report, for the hub and for the page's own downloads. Every figure is read as the person who
 * asks, through the same loader and view as the page, so a file can't hold what their screen hides.
 */
export async function profitLossFile(
  ws: Workspace,
  setup: FinanceSetup,
  o: {
    /** null: the whole business. More than one: a statement for each. */
    places: { id: string | null; name: string }[];
    from: string;
    to: string;
    part?: Part | null;
    generatedAt: Date;
  },
): Promise<ReportFile> {
  const t = (await getTranslations("finance")) as unknown as Say;
  const { from, to, part = null } = o;
  const words = (a: string, b: string) =>
    a === b ? formatMonth(a) : t("pl.period", { from: formatMonth(a), to: formatMonth(b) });
  const year = { from: addMonths(from, -12), to: addMonths(to, -12) };
  const inputs: FileInput[] = [];
  const worked: string[] = [];
  const plans: string[] = [];
  let current = true;
  // One after another: the database works on one month of a business at a time.
  for (const place of o.places) {
    const now = await loadView(ws, setup, place.id, { from, to }, part);
    if (!now) throw new ReportBusy();
    const before = await loadView(ws, setup, place.id, year, part).catch(() => null);
    const plan = await loadPlan(ws, place.id, { from, to }, { seesPay: setup.sees_pay, part });
    if (plan) plans.push(planWords(t, plan.budgets, now.view.open));
    current &&= now.data.current;
    if (now.data.workedOutAt) worked.push(now.data.workedOutAt);
    inputs.push({
      name: o.places.length > 1 ? place.name : undefined,
      view: now.view,
      before: before?.view ?? null,
      plan: plan?.view ?? null,
      several: from !== to,
      part: !!part,
    });
  }
  const base = await reportBase(
    {
      ws,
      generatedAt: o.generatedAt,
      scope: {
        period: "custom",
        from,
        to: addDays(addMonths(to, 1), -1),
        location: "",
        locations: [],
        properties: [],
        propertyLabel: o.places.map((p) => p.name).join(", "),
      },
    },
    {
      title: part ? `${t("pl.title")}: ${t(`areas.${part}`)}` : t("pl.title"),
      about: t("pl.file.about"),
      glossary: profitLossGlossary(t),
    },
  );
  const findings = profitLossFindings(t, inputs);
  const linked = await loadFromLink(ws, from === to ? from : null);
  const clock = { month: monthOf(londonToday()), at: o.generatedAt };
  const sources = [
    ...new Set(
      o.places.flatMap((p) => accountsWords(t, linked, { place: p.id, from, to, now: clock })),
    ),
  ];
  const left = await loadLeftOut(ws, from, to);
  const without = [
    ...new Set(o.places.flatMap((p) => leftOutWords(t, left, { place: p.id, from, to }) ?? [])),
  ];
  return {
    ...base,
    // Whole months, and at most 12 of them: not always the days that the hub was asked for.
    covers: {
      from,
      to: addDays(addMonths(to, 1), -1),
      place: o.places.length === 1 ? o.places[0] : null,
    },
    meta: [
      ...base.meta,
      [t("pl.file.before"), words(year.from, year.to)],
      [t("pl.budget.column"), plans.length ? [...new Set(plans)].join(" ") : t("pl.budget.none")],
      ...(worked.length
        ? [[t("pl.file.worked"), formatDateTime(worked.sort()[0])] as [string, string]]
        : []),
      ...(sources.length ? [[t("pl.file.source"), sources.join(" ")] as [string, string]] : []),
    ],
    findings: [
      ...(current ? [] : [{ text: t("pl.file.findStale"), problem: true }]),
      ...without.map((text) => ({ text, problem: true })),
      ...findings,
    ],
    problemCount: inputs.reduce(
      (n, i) => n + gapsOf(i.view).length + unenteredOf(i.view).length + unknownOf(i.view).length,
      without.length,
    ),
    sections: inputs.flatMap((i) => profitLossSections(t, i)),
    footnote: t("footNote"),
  };
}

/** The hub's period as whole months: at most 12 of them, and none that has not begun. */
export function wholeMonths(from: string, to: string) {
  const last = monthOf(to);
  const months = monthsBetween(monthOf(from), last).slice(-MOST);
  return { from: months[0] ?? last, to: last };
}

export async function buildProfitLoss(ctx: BuildContext): Promise<ReportFile> {
  const { ws, scope } = ctx;
  const [setup, t] = await Promise.all([loadSetup(ws), getTranslations("finance")]);
  const own = new Set([...setup.locations, ...setup.closed_locations].map((l) => l.id));
  const one = scope.location !== "all" && scope.properties.length > 1;
  const places =
    setup.whole_business && !one
      ? [{ id: null, name: t("wholeBusiness") }]
      : scope.locations.filter((l) => own.has(l.id)).map(({ id, name }) => ({ id, name }));
  return profitLossFile(ws, setup, {
    places,
    ...wholeMonths(scope.from, scope.to),
    generatedAt: ctx.generatedAt,
  });
}
