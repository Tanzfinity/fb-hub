import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { BedDouble, Coins, Percent, TrendingUp, Users } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { LeftOutNote } from "@/modules/finance/components/left-out";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Field, Select } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { ListRow } from "@/components/ui/list-row";
import { ActionRow, BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { StatTile, StatTileRow } from "@/components/ui/stat-tile";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { listMyProperties } from "@/core/properties";
import { can, getWorkspace, type Workspace } from "@/core/tenancy";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import {
  driverKind,
  isDriven,
  linesOf,
  linesToAdd,
  lineId,
  RISES,
  riseOf,
  SALES_DRIVERS,
  sumOf,
  whyHidden,
  yearMonths,
  yearName,
  type Budget,
  type BudgetArea,
  type LineYear,
  type Rise,
} from "@/modules/finance/budget";
import { noteWords, propertiesWords } from "@/modules/finance/budget-notes";
import { loadBudget, loadBudgets, loadRotaOffer } from "@/modules/finance/budget-load";
import { changeOf, groupsOf, roomFigures, tableOf } from "@/modules/finance/budget-table";
import {
  AskPartForm,
  AssumptionsForm,
  DeleteBudgetForm,
  ImportBudgetForm,
  MoveForm,
  NewVersionForm,
  PurchaseForm,
  ReadyForm,
  StopAskingForm,
  ToRotaForm,
  type RiseValue,
} from "@/modules/finance/components/budget-forms";
import { BudgetLineForm } from "@/modules/finance/components/budget-line-form";
import { BudgetTable, type YearBefore } from "@/modules/finance/components/budget-table";
import { DownloadMenu } from "@/modules/finance/components/download-menu";
import { FootNote } from "@/modules/finance/components/month-bar";
import { loadSetup } from "@/modules/finance/data";
import { bpToInput, penceToInput } from "@/modules/finance/money";
import { addMonths, formatMonth, monthOf } from "@/modules/finance/months";
import { budgetGate } from "@/modules/finance/open";
import { amountWords, formatShare, type Say } from "@/modules/finance/pl-words";
import type { Cell } from "@/modules/finance/profit-loss";
import { loadView } from "@/modules/finance/profit-loss-load";
import { WHOLE_BUSINESS } from "@/modules/finance/schemas";
import {
  AREAS,
  LINE_KEYS,
  lineSection,
  type Area,
  type LineKey,
} from "@/modules/finance/statement";
import { HeadcountBudget } from "@/modules/hr/components/headcount-budget";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.budgets");
  return { title: t("title") };
}

const toInput = (p: number | null) =>
  p !== null && p < 0 ? `-${penceToInput(-p)}` : penceToInput(p);
/** Lines go in every part, or only in the shared one, as in public.fin_save_budget_lines(). */
const BY_AREA = new Set(["stock", "wages", "direct", "shared"]);

/** One budget: its year by month, its lines, what it assumes, its departments and its approval (picture 6). */
export default async function BudgetPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/budgets/[id]">) {
  const { orgSlug, id } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = (await getTranslations("finance")) as unknown as Say;
  const list = `/app/${ws.organisation.slug}/finance/budgets`;
  const base = `${list}/${encodeURIComponent(id)}`;
  const gate = await budgetGate(ws, { title: t("budgets.title"), next: base });
  if (gate) return gate;
  const [b, places, all] = await Promise.all([
    loadBudget(ws, id),
    listMyProperties(ws),
    loadBudgets(ws),
  ]);
  if (!b) notFound();

  const months = yearMonths(b.year_start);
  const place =
    b.location_id === null
      ? t("wholeBusiness")
      : (places.find((p) => p.id === b.location_id)?.name ?? t("propertyLabel"));
  const byline = [
    t(b.author ? "budgets.byline" : "budgets.bylineNobody", {
      place,
      version: b.version,
      author: b.author ?? "",
    }),
    t(`budgets.status.${b.status}`),
  ].join(". ");
  const on = { orgSlug: ws.organisation.slug, id: b.id };
  const edits = b.whole ? !!b.can_edit : b.status === "draft";
  const lines = linesOf(b);
  const hidden = lines.some((l) => l.hidden);
  const others = all.filter((x) => x.whole && x.id !== b.id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={b.name}
        eyebrow={byline}
        back={{ href: list, label: t("budgets.back") }}
        actions={
          b.whole ? (
            <>
              {others.length ? (
                <Link
                  href={`${list}?a=${b.id}#compare`}
                  className={buttonVariants({ variant: "secondary" })}
                >
                  {t("budgets.compare.link")}
                </Link>
              ) : null}
              {b.can_edit ? (
                <a href="#import" className={buttonVariants({ variant: "secondary" })}>
                  {t("budgets.import.title")}
                </a>
              ) : null}
              <DownloadMenu href={`${base}/download?v=${b.version}`} name={b.name} />
            </>
          ) : undefined
        }
      />
      <FinanceTabs ws={ws} />
      {b.whole ? (
        <WholeBudget ws={ws} t={t} b={b} months={months} on={on} />
      ) : (
        <Mine t={t} b={b} on={on} edits={edits} />
      )}
      <Lines
        t={t}
        b={b}
        lines={lines}
        months={months}
        edits={edits}
        open={sp.line}
        base={base}
        on={on}
      />
      {b.whole ? (
        <>
          <div className="grid items-start gap-6 lg:grid-cols-3">
            <Assumes t={t} b={b} months={months} on={on} />
            <Departments t={t} b={b} on={on} />
            <Purchases t={t} b={b} months={months} on={on} />
          </div>
          {b.can_edit ? (
            <TintBox id="import" heading="h2" tone="peach" title={t("budgets.import.title")}>
              <BoxBody>
                <ImportBudgetForm {...on} hidden={hidden} />
              </BoxBody>
            </TintBox>
          ) : null}
          <Suspense fallback={null}>
            <HeadcountBudget ws={ws} id={b.id} />
          </Suspense>
          <Suspense fallback={null}>
            <RotaOfferBox ws={ws} t={t} b={b} on={on} />
          </Suspense>
          {can(ws, "finance.budget") && can(ws, "finance.view") ? (
            <TintBox heading="h2" tone="cream" title={t("budgets.start.versionTitle")}>
              <BoxBody>
                <p className="max-w-3xl">
                  {t(
                    b.status === "approved"
                      ? "budgets.start.versionBody"
                      : "budgets.start.versionBodyDraft",
                  )}
                </p>
                <NewVersionForm
                  {...on}
                  place={b.location_id ?? WHOLE_BUSINESS}
                  year={b.year_start}
                  name={b.name}
                  reason={b.status === "approved"}
                />
                {b.can_edit ? (
                  <details>
                    <summary className="text-accent-text flex min-h-11 cursor-pointer items-center font-semibold">
                      {t("budgets.move.delete")}
                    </summary>
                    <DeleteBudgetForm {...on} seen={b.revision ?? 0} />
                  </details>
                ) : null}
              </BoxBody>
            </TintBox>
          ) : null}
        </>
      ) : null}
      <FootNote />
    </div>
  );
}

type On = { orgSlug: string; id: string };

async function WholeBudget({
  ws,
  t,
  b,
  months,
  on,
}: {
  ws: Workspace;
  t: Say;
  b: Budget;
  months: string[];
  on: On;
}) {
  const rows = tableOf(b, months);
  const now = monthOf(londonToday());
  const from = addMonths(b.year_start, -12);
  const last = addMonths(b.year_start, -1);
  // The year before, read as this person reads the profit and loss: it hides what that hides.
  const before =
    can(ws, "finance.view") && from <= now
      ? {
          label: yearName(from),
          soFar: last >= now,
          view: loadSetup(ws)
            .then((setup) =>
              loadView(ws, setup, b.location_id, { from, to: last >= now ? now : last }),
            )
            .then<YearBefore, YearBefore>(
              (x) => (x ? { rows: groupsOf(x.view), soFar: last >= now } : null),
              () => null,
            ),
        }
      : null;
  return (
    <>
      <Figures t={t} b={b} rows={rows} before={before} />
      <Approval t={t} b={b} on={on} />
      <WhyHidden t={t} reasons={whyHidden(b.lines)} />
      {before ? (
        <Suspense fallback={null}>
          <LeftOutNote
            ws={ws}
            place={b.location_id}
            periods={[{ from, to: last >= now ? now : last }]}
            year={before.label}
          />
        </Suspense>
      ) : null}
      <BudgetTable yearStart={b.year_start} months={months} rows={rows} before={before} />
    </>
  );
}

/** Why wages are hidden from this person, in words. */
function WhyHidden({ t, reasons }: { t: Say; reasons: string[] }) {
  if (!reasons.length) return null;
  return (
    <Alert tone="info">
      {reasons.map((r) => (
        <p key={r}>{t(`hidden.${r}`)}</p>
      ))}
    </Alert>
  );
}

type Before = { label: string; soFar: boolean; view: Promise<YearBefore> } | null;

function Figures({
  t,
  b,
  rows,
  before,
}: {
  t: Say;
  b: Budget;
  rows: ReturnType<typeof tableOf>;
  before: Before;
}) {
  const of = (key: string) => rows.find((r) => r.key === key)?.year;
  const [sales, ebitda, wages] = ["sales", "ebitda", "wages"].map(of) as (Cell | undefined)[];
  const rooms = roomFigures(b);
  const known = (c: Cell | undefined) =>
    !c
      ? null
      : c.pence === null && c.word !== "hidden"
        ? t("budgets.table.notFilled")
        : amountWords(t, c);
  const beside = before ? (
    <Suspense fallback={t("pl.loading")}>
      <SalesBefore t={t} sales={sales} before={before} />
    </Suspense>
  ) : undefined;
  const rate = (c: Cell | undefined) =>
    c?.margin === "known"
      ? t("budgets.figures.ofSales", { share: formatShare(c.marginBp!) })
      : t(c?.word === "hidden" ? "pl.words.hidden" : "budgets.table.notFilled");
  return (
    <Card className="p-0">
      <StatTileRow>
        <StatTile
          icon={Coins}
          label={t("budgets.figures.sales")}
          value={known(sales)}
          footnote={beside}
        />
        <StatTile
          icon={TrendingUp}
          label={t("budgets.figures.ebitda")}
          value={known(ebitda)}
          footnote={
            ebitda?.margin === "known"
              ? t("budgets.figures.ofSales", { share: formatShare(ebitda.marginBp!) })
              : undefined
          }
        />
        {wages ? (
          <StatTile
            icon={Users}
            label={t("budgets.figures.wages")}
            value={rate(wages)}
            footnote={wages.pence === null ? undefined : formatPence(wages.pence)}
          />
        ) : null}
      </StatTileRow>
      {rooms ? (
        <StatTileRow className="border-border border-t">
          <StatTile
            icon={Percent}
            label={t("budgets.figures.soldRooms")}
            value={`${rooms.soldTenths.toFixed(1)}%`}
            footnote={t("budgets.figures.allYear")}
          />
          <StatTile
            icon={BedDouble}
            label={t("budgets.figures.rate")}
            value={formatPence(rooms.ratePence)}
            footnote={t("budgets.figures.allYear")}
          />
        </StatTileRow>
      ) : null}
    </Card>
  );
}

async function SalesBefore({
  t,
  sales,
  before,
}: {
  t: Say;
  sales: Cell | undefined;
  before: NonNullable<Before>;
}) {
  const view = await before.view;
  const then = view?.rows.find((r) => r.key === "sales")?.year;
  if (!then || then.pence === null) return null;
  const change = before.soFar ? null : changeOf(sales?.pence ?? null, then.pence);
  if (change === null)
    return t(before.soFar ? "budgets.figures.soFar" : "budgets.figures.before", {
      amount: amountWords(t, then),
      year: before.label,
    });
  const key = change > 0 ? "above" : change < 0 ? "below" : "same";
  return t(`budgets.figures.${key}`, {
    share: `${Math.abs(change).toFixed(1)}%`,
    year: before.label,
  });
}

/** Where the budget is, and what this person can do about it. A person approves; nothing is approved by itself. */
function Approval({ t, b, on }: { t: Say; b: Budget; on: On }) {
  const by = (key: "sentBy" | "approvedBy", name: string | null | undefined, at: string) =>
    t(`budgets.move.${key}${name ? "" : "Nobody"}`, { name: name ?? "", when: formatDateTime(at) });
  const waiting = (b.parts ?? 0) - (b.ready ?? 0);
  const move = { ...on, seen: b.revision ?? 0 };
  // Hidden wages, and no total of them either: public.fin_move_budget() asks for the same.
  const unseen =
    b.lines.some((l) => l.status === "hidden") && !b.lines.some((l) => l.area === "all");
  const confirm = [
    b.approve === "alone" && ("alone" as const),
    b.approve === "yes" && b.approver_changed && ("changed" as const),
    unseen && ("unseen" as const),
  ].filter((x) => x !== false && x !== undefined);
  const facts = [
    b.reason && t("budgets.move.reasonIs", { reason: b.reason }),
    b.status === "draft" &&
      b.returned_reason &&
      t("budgets.move.returned", { reason: b.returned_reason }),
    b.status === "draft" && b.can_edit && t("budgets.move.draft"),
    b.status === "draft" &&
      b.can_edit &&
      waiting > 0 &&
      t("budgets.move.partsWaiting", { count: waiting }),
    b.status !== "draft" && b.sent_at && by("sentBy", b.sent_by, b.sent_at),
    b.status === "sent" && b.approve === "no" && t("budgets.move.waiting"),
    b.approve === "someone_else" && t("budgets.move.someoneElse"),
    b.status === "sent" && b.replaces && t("budgets.move.replaces"),
    b.approved_at && by("approvedBy", b.approved_by, b.approved_at),
    b.approved_alone && t("budgets.move.wasAlone"),
    b.approved_changed && t("budgets.move.wasChanged"),
    b.approved_unseen && t("budgets.move.wasUnseen"),
    b.status === "replaced" && t("budgets.move.replaced"),
    ...noteWords(t, b),
  ].filter((x): x is string => !!x);
  return (
    <TintBox
      id="approval"
      heading="h2"
      tone="peach"
      title={t("budgets.move.title")}
      count={t(`budgets.status.${b.status}`)}
    >
      <BoxBody>
        {facts.length ? (
          <div className="flex max-w-3xl flex-col gap-1.5">
            {facts.map((f) => (
              <p key={f}>{f}</p>
            ))}
          </div>
        ) : null}
        {b.can_edit ? <MoveForm {...move} to="send" /> : null}
        {b.approve === "yes" || b.approve === "alone" ? (
          <MoveForm
            {...move}
            to="approve"
            confirm={confirm}
            reason={b.replaces && !b.reason ? "replaceReason" : undefined}
          />
        ) : null}
        {b.can_take_back ? <MoveForm {...move} to="takeBack" /> : null}
        {b.can_return && !b.can_take_back ? (
          <MoveForm {...move} to="return" reason="returnReason" />
        ) : null}
      </BoxBody>
    </TintBox>
  );
}

/** For somebody who was only asked for a part: the state of it, and nothing of the rest. */
function Mine({ t, b, on, edits }: { t: Say; b: Budget; on: On; edits: boolean }) {
  return (
    <TintBox
      heading="h2"
      tone="peach"
      title={t("budgets.parts.mineTitle")}
      description={t("budgets.parts.mineHint")}
    >
      <OpenRows>
        {b.part_list.map((p) => (
          <ActionRow
            key={p.area}
            phoneFit
            title={t(`areas.${p.area}`)}
            meta={p.department}
            word={t(p.ready_at ? "budgets.parts.ready" : "budgets.parts.waiting")}
            alert={!p.ready_at}
          >
            {edits ? (
              <ReadyForm {...on} seen={p.revision} area={p.area} ready={!!p.ready_at} mine />
            ) : null}
          </ActionRow>
        ))}
      </OpenRows>
    </TintBox>
  );
}

function Lines({
  t,
  b,
  lines,
  months,
  edits,
  open,
  base,
  on,
}: {
  t: Say;
  b: Budget;
  lines: LineYear[];
  months: string[];
  edits: boolean;
  open: unknown;
  base: string;
  on: On;
}) {
  const name = (l: { area: BudgetArea; line: LineKey }) =>
    lineSection(l.line) === "sales"
      ? t(`lines.${l.line}`)
      : `${t(`lines.${l.line}`)}, ${t(`areas.${l.area}`)}`;
  const areas: readonly Area[] = b.whole ? AREAS : b.my_parts;
  const more = edits
    ? linesToAdd(
        lines,
        LINE_KEYS.filter((key) => key !== "asset_sales").map((key) => ({
          key,
          section: lineSection(key),
          by_area: BY_AREA.has(lineSection(key)),
        })),
        { areas, whole: b.location_id === null, own: b.notes?.to_fill },
      )
    : [];
  const chosen = lines.find((l) => lineId(l) === open);
  const fresh = more.find((l) => lineId(l) === open);
  const at = chosen ?? fresh;
  const meta = (l: LineYear) => {
    const parts = [
      l.how === "drivers" && isDriven(l.line)
        ? t("budgets.lines.drivers", { what: t(`budgets.what.${l.line}`) })
        : l.how === "share"
          ? t("budgets.lines.share", { share: `${(l.shareBp ?? 0) / 100}%` })
          : t("budgets.lines.typed"),
      l.gaps.length > 0 && t("budgets.lines.gaps", { count: l.gaps.length }),
    ];
    return parts.filter(Boolean).join(". ");
  };
  const total = (l: LineYear) =>
    l.year !== null
      ? formatPence(l.year)
      : t(l.hidden ? "pl.words.hidden" : "budgets.table.notFilled");
  return (
    <>
      {at ? (
        <TintBox
          id="line"
          heading="h2"
          tone="mauve"
          title={name(at)}
          action={
            <Link
              href={`${base}#lines`}
              scroll
              className="text-accent-text inline-flex min-h-11 items-center underline-offset-4 hover:underline"
            >
              {t("budgets.lines.close")}
            </Link>
          }
        >
          {edits ? (
            <BoxBody>
              <EditLine t={t} b={b} on={on} at={at} line={chosen} months={months} />
            </BoxBody>
          ) : (
            <FactRows
              phoneFit
              facts={[
                ...chosen!.months.map((m) => ({
                  label: formatMonth(m.month),
                  value:
                    m.amount !== null
                      ? formatPence(m.amount)
                      : t(m.status === "hidden" ? "pl.words.hidden" : "budgets.table.notFilled"),
                })),
                { label: t("budgets.lines.total"), value: total(chosen!) },
              ]}
            />
          )}
        </TintBox>
      ) : null}
      <TintBox
        id="lines"
        heading="h2"
        tone="cream"
        title={t("budgets.lines.title")}
        count={lines.length}
        description={t(edits ? "budgets.lines.hint" : "budgets.lines.hintRead")}
      >
        {lines.length ? (
          <ul className="divide-border border-border divide-y border-t">
            {lines.map((l) => (
              <li key={lineId(l)}>
                <ListRow
                  href={`${base}?line=${lineId(l)}#line`}
                  fullTitle
                  title={name(l)}
                  meta={meta(l)}
                  tone={l.gaps.length ? "warning" : "accent"}
                  trailing={<span className="shrink-0 font-bold tabular-nums">{total(l)}</span>}
                />
              </li>
            ))}
          </ul>
        ) : (
          <BoxBody>
            <p>{t("budgets.lines.none")}</p>
          </BoxBody>
        )}
        {more.length ? (
          <BoxBody>
            <form method="get" action={`${base}#line`} className="flex flex-wrap items-end gap-3">
              <div className="min-w-0 flex-1 basis-60 sm:max-w-md">
                <Field id="add-line" label={t("budgets.lines.add")}>
                  <Select name="line" required defaultValue="">
                    <option value="">{t("budgets.lines.choose")}</option>
                    {more.map((l) => (
                      <option key={lineId(l)} value={lineId(l)}>
                        {name(l)}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Button type="submit" variant="secondary">
                {t("budgets.lines.addButton")}
              </Button>
            </form>
          </BoxBody>
        ) : null}
      </TintBox>
    </>
  );
}

function EditLine({
  t,
  b,
  on,
  at,
  line,
  months,
}: {
  t: Say;
  b: Budget;
  on: On;
  at: { area: BudgetArea; line: LineKey };
  line: LineYear | undefined;
  months: string[];
}) {
  const key = riseOf(at.line);
  const wage = lineSection(at.line) === "wages";
  const rise =
    key && (key !== "pay_rise" || b.sees_pay) ? b.drivers.find((d) => d.driver === key) : undefined;
  const drivers = isDriven(at.line)
    ? Object.fromEntries(
        SALES_DRIVERS[at.line].map((d) => [
          d,
          months.map((m) => {
            const v = b.drivers.find((x) => x.driver === d && x.month === m)?.value ?? null;
            const kind = driverKind(d);
            return kind === "count"
              ? String(v ?? "")
              : kind === "percent"
                ? bpToInput(v)
                : penceToInput(v);
          }),
        ]),
      )
    : {};
  const sales = months.map((m) => {
    const list = b.lines.filter(
      (l) =>
        l.month === m &&
        lineSection(l.line) === "sales" &&
        (at.area === "shared" || at.area === "business" || l.area === at.area),
    );
    return list.length ? sumOf(list.map((l) => l.amount_pence)) : null;
  });
  return (
    <>
      {wage && !b.sees_pay && line?.months.some((m) => m.amount !== null) ? (
        <p className="text-muted-foreground max-w-3xl text-sm">{t("budgets.lines.mine")}</p>
      ) : null}
      {at.area === "business" ? (
        <Alert tone="info">
          {t("budgets.lines.business")} {propertiesWords(t, b, at.line)}
        </Alert>
      ) : null}
      {line ? null : <Alert tone="info">{t("budgets.lines.notInBudget")}</Alert>}
      <BudgetLineForm
        key={`${lineId(at)} ${line?.seen ?? ""}`}
        {...on}
        area={at.area}
        line={at.line}
        how={line?.how ?? "typed"}
        share={bpToInput(line?.shareBp ?? null)}
        months={months}
        typed={months.map((m) => toInput(line?.months.find((x) => x.month === m)?.base ?? null))}
        drivers={drivers}
        sales={sales}
        rise={rise ? { bp: rise.value, from: months.indexOf(rise.month) } : null}
        seen={line ? line.seen : null}
        hidden={line?.hidden ?? false}
        canRemove={!!line && !line.hidden}
      />
    </>
  );
}

function Assumes({ t, b, months, on }: { t: Say; b: Budget; months: string[]; on: On }) {
  const rise = (key: Rise): RiseValue => {
    const d = b.drivers.find((x) => x.driver === key);
    return d ? { bp: d.value, month: d.month } : null;
  };
  const words = (key: Rise) => {
    if (key === "pay_rise" && !b.sees_pay) return t("budgets.assumes.payHidden");
    const r = rise(key);
    return r
      ? t("budgets.assumes.since", { share: `${r.bp / 100}%`, month: formatMonth(r.month) })
      : t("budgets.assumes.none");
  };
  const driven = linesOf(b).filter((l) => l.how === "drivers");
  return (
    <TintBox id="assumes" heading="h2" tone="cream" title={t("budgets.assumes.title")}>
      <FactRows
        phoneFit
        facts={[
          b.started_from && {
            label: t("budgets.assumes.from"),
            value: t(`budgets.start.froms.${b.started_from}`),
          },
          ...driven.map((l) => ({
            label: t(`lines.${l.line}`),
            value: t("budgets.lines.drivers", { what: t(`budgets.what.${l.line}`) }),
          })),
          ...RISES.map((key) => ({ label: t(`budgets.assumes.${key}`), value: words(key) })),
          b.sees_pay && {
            label: t("budgets.assumes.people"),
            value: b.wage_people ? String(b.wage_people) : t("budgets.assumes.peopleNone"),
          },
        ]}
      />
      {b.can_edit ? (
        <OpenRows>
          <OpenRow title={t("budgets.assumes.change")}>
            <AssumptionsForm
              key={b.assumed_at}
              {...on}
              months={months}
              name={b.name}
              seen={b.assumed_at ?? 0}
              rises={{
                pay_rise: rise("pay_rise"),
                price_rise: rise("price_rise"),
                energy_rise: rise("energy_rise"),
              }}
              people={b.wage_people ?? null}
              seesPay={b.sees_pay}
            />
          </OpenRow>
        </OpenRows>
      ) : null}
    </TintBox>
  );
}

function Departments({ t, b, on }: { t: Say; b: Budget; on: On }) {
  const count = b.part_list.length
    ? t("budgets.parts.count", { ready: b.ready ?? 0, all: b.parts ?? 0 })
    : undefined;
  return (
    <TintBox
      id="departments"
      heading="h2"
      tone="peach"
      title={t("budgets.parts.title")}
      count={count}
    >
      {b.part_list.length ? (
        <OpenRows>
          {b.part_list.map((p) => {
            const shared = {
              title: t(`areas.${p.area}`),
              meta: p.person
                ? t("budgets.parts.who", { department: p.department, person: p.person })
                : p.department,
              word: t(p.ready_at ? "budgets.parts.ready" : "budgets.parts.waiting"),
              alert: !p.ready_at,
              phoneFit: true,
            };
            return b.can_edit ? (
              <OpenRow key={p.area} {...shared}>
                <div className="flex flex-wrap gap-3">
                  <ReadyForm
                    {...on}
                    seen={p.revision}
                    area={p.area}
                    ready={!!p.ready_at}
                    mine={b.my_parts.includes(p.area)}
                  />
                  <StopAskingForm {...on} area={p.area} />
                </div>
              </OpenRow>
            ) : (
              <ActionRow key={p.area} {...shared} />
            );
          })}
        </OpenRows>
      ) : (
        <BoxBody>
          <p>{t("budgets.parts.none")}</p>
        </BoxBody>
      )}
      {b.can_edit ? (
        <OpenRows>
          <OpenRow title={t("budgets.parts.ask")}>
            {b.people?.length ? (
              <AskPartForm {...on} people={b.people} />
            ) : (
              <p>{t("budgets.parts.nobody")}</p>
            )}
          </OpenRow>
        </OpenRows>
      ) : null}
    </TintBox>
  );
}

function Purchases({ t, b, months, on }: { t: Say; b: Budget; months: string[]; on: On }) {
  const list = b.purchases ?? [];
  return (
    <TintBox
      id="purchases"
      heading="h2"
      tone="mauve"
      title={t("budgets.purchases.title")}
      count={list.length ? formatPence(list.reduce((n, p) => n + p.amount_pence, 0)) : undefined}
    >
      {list.length ? (
        <OpenRows>
          {list.map((p) => {
            const shared = {
              title: p.name,
              meta: t("budgets.purchases.when", {
                month: formatMonth(p.month),
                area: t(`areas.${p.area}`),
              }),
              word: formatPence(p.amount_pence),
              phoneFit: true,
            };
            return b.can_edit ? (
              <OpenRow key={p.id} {...shared}>
                <PurchaseForm {...on} months={months} item={p} />
              </OpenRow>
            ) : (
              <ActionRow key={p.id} {...shared} />
            );
          })}
        </OpenRows>
      ) : null}
      <BoxBody>
        <p>
          {list.length ? null : `${t("budgets.purchases.none")} `}
          {t("budgets.purchases.note")}
        </p>
      </BoxBody>
      {b.can_edit ? (
        <OpenRows>
          <OpenRow title={t("budgets.purchases.add")}>
            <PurchaseForm {...on} months={months} />
          </OpenRow>
        </OpenRows>
      ) : null}
    </TintBox>
  );
}

/** The wages of the approved budget as weekly budgets of the Rota: an offer that a person accepts. */
async function RotaOfferBox({ ws, t, b, on }: { ws: Workspace; t: Say; b: Budget; on: On }) {
  if (
    b.status !== "approved" ||
    b.location_id === null ||
    !b.sees_pay ||
    !can(ws, "finance.budget") ||
    !ws.enabledModules.has("rota")
  )
    return null;
  const offer = await loadRotaOffer(ws, b.id);
  if (!offer) return null;
  const { weeks } = offer;
  const have = weeks.filter((w) => w.now_pence !== null).length;
  return (
    <TintBox id="rota" heading="h2" tone="peach" title={t("budgets.rota.title")}>
      <BoxBody>
        {offer.refused ? null : <p className="max-w-3xl">{t("budgets.rota.body")}</p>}
        {offer.refused ? (
          <Alert tone="info">{offer.refused}</Alert>
        ) : weeks.length === 0 ? (
          <p>{t("budgets.rota.none")}</p>
        ) : (
          <>
            <p className="font-semibold">
              {t("budgets.rota.weeks", {
                count: weeks.length,
                from: formatDate(weeks[0].week_start),
                total: formatPence(weeks.reduce((n, w) => n + w.amount_pence, 0)),
              })}{" "}
              {have ? t("budgets.rota.have", { count: have }) : null}
            </p>
            <ToRotaForm {...on} replaceable={have > 0} />
          </>
        )}
      </BoxBody>
      {weeks.length ? (
        <OpenRows>
          <OpenRow title={t("budgets.rota.show")} flush>
            <FactRows
              phoneFit
              facts={weeks.map((w) => ({
                label:
                  t("budgets.rota.week", { day: formatDate(w.week_start) }) +
                  (w.now_pence === null
                    ? ""
                    : `. ${t("budgets.rota.now", { amount: formatPence(w.now_pence) })}`),
                value: formatPence(w.amount_pence),
              }))}
            />
          </OpenRow>
        </OpenRows>
      ) : null}
    </TintBox>
  );
}
