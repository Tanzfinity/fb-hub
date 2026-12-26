import { TableScroll } from "@/components/ui/table-scroll";
import { cn } from "@/lib/utils";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Select } from "@/components/ui/form-controls";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody, FactRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { getCurrentProperty, listMyProperties } from "@/core/properties";
import { can, getWorkspace, type Workspace } from "@/core/tenancy";
import { londonToday } from "@/core/time";
import {
  choiceOf,
  whyHidden,
  yearMonths,
  yearName,
  type BudgetHead,
} from "@/modules/finance/budget";
import { loadBudget, loadBudgets } from "@/modules/finance/budget-load";
import { tableOf } from "@/modules/finance/budget-table";
import { StartBudgetForm } from "@/modules/finance/components/budget-forms";
import { groupName } from "@/modules/finance/components/budget-table";
import { FootNote } from "@/modules/finance/components/month-bar";
import { loadSetup } from "@/modules/finance/data";
import { addMonths, monthOf } from "@/modules/finance/months";
import { budgetGate } from "@/modules/finance/open";
import { amountWords, formatShare, signedPence, type Say } from "@/modules/finance/pl-words";
import type { Cell } from "@/modules/finance/profit-loss";
import { WHOLE_BUSINESS } from "@/modules/finance/schemas";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.budgets");
  return { title: t("title") };
}

/** Every budget by year, two of them side by side, and a form to start one. */
export default async function BudgetsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/budgets">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("finance.budgets");
  const tf = await getTranslations("finance");
  const base = `/app/${ws.organisation.slug}/finance/budgets`;
  const gate = await budgetGate(ws, { title: t("title"), next: base });
  if (gate) return gate;

  // Drafting a whole budget needs the figures of Finance; a department only fills in its part.
  const drafts = can(ws, "finance.budget") && can(ws, "finance.view");
  const [budgets, places, setup, { current }] = await Promise.all([
    loadBudgets(ws),
    listMyProperties(ws),
    drafts ? loadSetup(ws) : null,
    getCurrentProperty(ws),
  ]);
  const placeName = (id: string | null) =>
    id === null
      ? tf("wholeBusiness")
      : (places.find((p) => p.id === id)?.name ??
        setup?.closed_locations.find((l) => l.id === id)?.name ??
        tf("propertyLabel"));
  const label = (b: BudgetHead) => choiceOf(b, placeName(b.location_id), t(`status.${b.status}`));
  const years = [...new Set(budgets.map((b) => b.year_start))];
  const whole = budgets.filter((b) => b.whole);

  const choices = setup
    ? [
        ...setup.locations.map((l) => ({ value: l.id, label: l.name })),
        ...(setup.whole_business ? [{ value: WHOLE_BUSINESS, label: tf("wholeBusiness") }] : []),
      ].sort((a, b) => Number(b.value === current?.id) - Number(a.value === current?.id))
    : [];
  const now = monthOf(londonToday());
  const firstOf = (year: number) =>
    `${year}-${String(setup?.settings.year_start_month ?? 1).padStart(2, "0")}-01`;
  const thisYear = Number(now.slice(0, 4));
  // The years that the database takes, and the next one to begin.
  const starts = [-1, 0, 1, 2]
    .map((n) => firstOf(thisYear + n))
    .filter((y) => y >= addMonths(now, -23) && y <= addMonths(now, 24));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("description")} />
      <FinanceTabs ws={ws} />
      {budgets.length === 0 ? (
        <EmptyState title={t("none")} body={t(drafts ? "noneBody" : "noneMine")} />
      ) : null}
      {years.map((y) => {
        const list = budgets.filter((b) => b.year_start === y);
        return (
          <ListRows
            key={y}
            title={t("year", { year: yearName(y) })}
            count={list.length}
            tone="mauve"
          >
            {list.map((b) => (
              <ListRow
                key={b.id}
                href={`${base}/${b.id}`}
                fullTitle
                title={b.name}
                meta={[
                  t(b.author ? "byline" : "bylineNobody", {
                    place: placeName(b.location_id),
                    version: b.version,
                    author: b.author ?? "",
                  }),
                  ...(b.my_parts.length
                    ? [t("yourPart", { parts: b.my_parts.map((a) => tf(`areas.${a}`)).join(", ") })]
                    : []),
                ].join(". ")}
                trailing={
                  <span className="shrink-0 text-right font-bold max-sm:max-w-24">
                    {t(`status.${b.status}`)}
                  </span>
                }
              />
            ))}
          </ListRows>
        );
      })}
      {setup && choices.length ? (
        <TintBox id="start" heading="h2" tone="peach" title={t("start.title")}>
          <BoxBody>
            <StartBudgetForm
              orgSlug={ws.organisation.slug}
              places={choices}
              years={starts}
              year={starts.find((y) => y > now) ?? starts.at(-1)!}
              budgets={whole.map((b) => ({ id: b.id, label: label(b) }))}
              seesPay={setup.sees_pay}
            />
          </BoxBody>
        </TintBox>
      ) : null}
      {whole.length > 1 ? (
        <TintBox id="compare" heading="h2" tone="cream" title={t("compare.title")}>
          <BoxBody>
            <form
              method="get"
              action="#compare"
              className="grid items-end gap-4 sm:grid-cols-[1fr_1fr_auto]"
            >
              {(["a", "b"] as const).map((k) => (
                <Field
                  key={k}
                  id={`compare-${k}`}
                  label={t(k === "a" ? "compare.first" : "compare.second")}
                >
                  <Select name={k} required defaultValue={typeof sp[k] === "string" ? sp[k] : ""}>
                    <option value="">{t("compare.choose")}</option>
                    {whole.map((b) => (
                      <option key={b.id} value={b.id}>
                        {label(b)}
                      </option>
                    ))}
                  </Select>
                </Field>
              ))}
              <Button type="submit" variant="secondary">
                {t("compare.button")}
              </Button>
            </form>
          </BoxBody>
          <Comparison ws={ws} a={sp.a} b={sp.b} heads={whole} placeName={placeName} />
        </TintBox>
      ) : null}
      <FootNote />
    </div>
  );
}

/** The years of two budgets. A figure hidden in one hides the difference too. */
async function Comparison({
  ws,
  a,
  b,
  heads,
  placeName,
}: {
  ws: Workspace;
  a: unknown;
  b: unknown;
  heads: BudgetHead[];
  placeName: (id: string | null) => string;
}) {
  const t = (await getTranslations("finance")) as unknown as Say;
  const pick = (x: unknown) => heads.find((h) => h.id === x);
  const [first, second] = [pick(a), pick(b)];
  if (!first || !second) return null;
  if (first.id === second.id)
    return (
      <div className="border-border border-t p-5">
        <Alert tone="info">{t("budgets.compare.same")}</Alert>
      </div>
    );
  const two = await Promise.all([loadBudget(ws, first.id), loadBudget(ws, second.id)]);
  if (!two[0] || !two[1]) return null;
  const [one, other] = two.map((x) => tableOf(x!, yearMonths(x!.year_start)));
  const keys = [
    ...one.filter((r) => r.kind !== "profit"),
    ...other.filter((r) => r.kind !== "profit" && !one.some((x) => x.key === r.key)),
    ...one.filter((r) => r.kind === "profit"),
  ].map((r) => ({ key: r.key, kind: r.kind }));
  const of = (rows: typeof one, key: string): Cell | undefined =>
    rows.find((r) => r.key === key)?.year;
  const words = (c: Cell | undefined) => (c ? amountWords(t, c) : t("pl.budget.absent"));
  const share = (c: Cell | undefined, kind: string) =>
    kind === "profit" && c?.margin === "known"
      ? t("budgets.figures.ofSales", { share: formatShare(c.marginBp!) })
      : "";
  const difference = (x: Cell | undefined, y: Cell | undefined) => {
    if (x?.word === "hidden" || y?.word === "hidden") return t("pl.words.hidden");
    // A group that one of them has not is nothing there; one that is not filled in is not known.
    const [p, q] = [x ? x.pence : 0, y ? y.pence : 0];
    if (p === null || q === null) return t("pl.budget.unknown");
    return signedPence(q - p);
  };
  const apart = first.location_id !== second.location_id;
  const name = (h: BudgetHead) =>
    t("budgets.compare.name", { name: h.name, version: h.version }) +
    (apart ? `, ${placeName(h.location_id)}` : "");
  const reasons = whyHidden([...two[0].lines, ...two[1].lines]);
  const lines = keys.map(({ key, kind }) => ({
    key,
    kind,
    name: groupName(t, key),
    values: [words(of(one, key)), words(of(other, key)), difference(of(one, key), of(other, key))],
    shares: [share(of(one, key), kind), share(of(other, key), kind)],
  }));
  const heading = [name(first), name(second), t("budgets.compare.difference")];
  return (
    <div className="border-border flex flex-col border-t">
      <div className="md:hidden">
        {lines.map((l) => (
          <section key={l.key} className="border-border not-first:border-t">
            <h3 className="px-5 pt-3 pb-1 font-bold">{l.name}</h3>
            <FactRows
              phoneFit
              className="border-t-0"
              facts={l.values.map((value, i) => ({
                // The share stands under the name: an amount has to fit in one piece.
                label: (
                  <>
                    {heading[i]}
                    {l.shares[i] ? (
                      <span className="text-muted-foreground block text-sm">{l.shares[i]}</span>
                    ) : null}
                  </>
                ),
                value,
              }))}
            />
          </section>
        ))}
      </div>
      <TableScroll label={t("budgets.compare.title")} className="max-md:hidden">
        <table className="w-full border-collapse">
          <thead className="bg-table-head">
            <tr>
              {[t("budgets.compare.line"), ...heading].map((h, i) => (
                <th
                  key={h}
                  scope="col"
                  className={cn("px-5 py-2 text-sm font-semibold", i ? "text-right" : "text-left")}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr
                key={l.key}
                data-compare={l.key}
                className={cn("border-border border-t", l.kind !== "line" && "font-bold")}
              >
                <th
                  scope="row"
                  className={cn("px-5 py-2.5 text-left", l.kind === "line" && "font-normal")}
                >
                  {l.name}
                </th>
                {l.values.map((v, i) => (
                  <td key={i} className="px-5 py-2.5 text-right tabular-nums">
                    {v}
                    {l.shares[i] ? (
                      <span className="text-muted-foreground block text-sm font-normal">
                        {l.shares[i]}
                      </span>
                    ) : null}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      <div className="text-muted-foreground flex max-w-3xl flex-col gap-1 px-5 py-3 text-sm">
        <p>{t("budgets.compare.hidden")}</p>
        {reasons.map((r) => (
          <p key={r}>{t(`hidden.${r}`)}</p>
        ))}
      </div>
    </div>
  );
}
