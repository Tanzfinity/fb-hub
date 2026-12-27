import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/data-table";
import { Badge, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { ShowMoreRows } from "@/components/ui/show-more";
import { TableScroll } from "@/components/ui/table-scroll";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { can, getWorkspace } from "@/core/tenancy";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { mayOpenCash } from "@/modules/finance/cash-access";
import { BillForm, VoidBillForm } from "@/modules/finance/components/bill-form";
import type { CostChoices } from "@/modules/finance/components/cost-fields";
import { ViewSwitch } from "@/modules/finance/components/dash/view-switch";
import { FromAccounts } from "@/modules/finance/components/from-accounts";
import { FootNote, MonthBar } from "@/modules/finance/components/month-bar";
import {
  OwedForm,
  PayBillsForm,
  PayOneForm,
  UndoPaymentForm,
  UseCreditForm,
} from "@/modules/finance/components/payment-forms";
import { EndCostForm, RegularCostForm } from "@/modules/finance/components/regular-cost-form";
import {
  loadBills,
  loadOwed,
  loadPayments,
  loadRegularCosts,
  loadSetup,
  type Bill,
  type Payment,
  type RegularCost,
} from "@/modules/finance/data";
import {
  addMonths,
  formatMonth,
  monthOf,
  monthOptions,
  parseMonth,
  periodWords,
} from "@/modules/finance/months";
import { financeGate } from "@/modules/finance/open";
import { creditsFor, owedGroups, toPay, type PayState } from "@/modules/finance/payments";
import { isLive, newestOf } from "@/modules/finance/regular-costs";
import { WHOLE_BUSINESS } from "@/modules/finance/schemas";
import { billLines, isTypedPay, locationsFor } from "@/modules/finance/setup";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.costs");
  return { title: t("title") };
}

const TABS = ["bills", "owed", "monthly"] as const;

/** Bills by the month they count in, those still to be paid, and costs that repeat every month. Wages are only here for somebody who can see pay. */
export default async function FinanceCostsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/costs">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("finance");
  const tc = await getTranslations("common");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/finance/costs`;
  const tab = TABS.find((k) => k === sp.tab) ?? "bills";
  const gate = await financeGate(ws, "finance.view", {
    title: t("costs.title"),
    next: tab === "bills" ? base : `${base}?tab=${tab}`,
  });
  if (gate) return gate;

  const today = londonToday();
  const now = monthOf(today);
  const setup = await loadSetup(ws);
  // The page opens every month that a form can save to.
  const last = addMonths(now, setup.months_ahead);
  const month = parseMonth(sp.month, today, setup.months_ahead);
  // Bills of the business itself are for people who cover all of it.
  const places = [
    ...locationsFor(setup, sp.property).map((l) => ({ value: l.id, label: l.name })),
    ...(setup.whole_business ? [{ value: WHOLE_BUSINESS, label: t("wholeBusiness") }] : []),
  ];
  const place = places.find((p) => p.value === sp.property)?.value ?? "";
  const lines = billLines(setup);
  // Only the lines this person can use: wages only for somebody who can see pay, and never agency staff.
  const shown = new Set(lines.map((l) => l.key));
  const mine = <T extends { location_id: string | null; line: string }>(rows: T[]) =>
    rows.filter((r) => shown.has(r.line) && (place !== WHOLE_BUSINESS || r.location_id === null));
  const location = place && place !== WHOLE_BUSINESS ? place : null;
  const recorded = setup.settings.payments_from !== null;
  const bills =
    tab === "bills"
      ? mine(await loadBills(ws, location, month))
      : tab === "owed" && recorded
        ? mine(await loadOwed(ws, location))
        : [];
  // Every monthly cost the person can see: a changed one may carry on at another property.
  const allCosts =
    tab === "monthly" ? (await loadRegularCosts(ws, null)).filter((c) => shown.has(c.line)) : [];
  const costs = mine(allCosts).filter(
    (c) => (!location || c.location_id === location) && (!c.to_month || c.to_month >= c.from_month),
  );

  const mayAdd = can(ws, "finance.bills") && places.length > 0;
  const choices: CostChoices = {
    places,
    companies: setup.companies.filter((c) => !c.archived),
    lines,
    months: monthOptions(today, 24, setup.months_ahead),
  };
  const query = (over: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    const all = {
      tab: tab === "bills" ? undefined : tab,
      property: place || undefined,
      month: tab === "bills" && month !== now ? month.slice(0, 7) : undefined,
      ...over,
    };
    for (const [k, v] of Object.entries(all)) if (v) q.set(k, v);
    const s = q.toString();
    return s ? `${base}?${s}` : base;
  };
  const here = query({});
  const cancel = (
    <Button asChild variant="secondary" size="lg">
      <Link href={here}>{tc("cancel")}</Link>
    </Button>
  );
  const adding = mayAdd && sp.new === "1";
  const open = bills.find((b) => b.id === sp.bill);
  const [payments, owed] = await Promise.all([
    open && recorded ? loadPayments(ws, open.id) : [],
    // A credit note may be for another property than the one on show.
    open && mayAdd && recorded && open.left_pence ? loadOwed(ws, null) : [],
  ]);
  const credits = open
    ? creditsFor(
        open,
        owed.filter((b) => shown.has(b.line)),
      )
    : [];
  const editing = mayAdd && open && !open.voided_at && sp.edit === "1";
  const changing =
    mayAdd && sp.edit === "1" ? costs.find((c) => c.id === sp.cost && isLive(c, now)) : undefined;
  /** The month a property closed: nothing can count there after it. */
  const closedIn = (id: string | null) =>
    setup.closed_locations.find((l) => l.id === id)?.last_month;
  const closed = closedIn(location);
  const upTo = (m: string) => (closed && m > closed ? closed : m);
  const start = {
    last: closed,
    place: place || undefined,
    line: lines.find((l) => l.key === sp.line)?.key,
  };

  const name = (id: string | null) =>
    id === null
      ? t("wholeBusiness")
      : ([...setup.locations, ...setup.closed_locations].find((l) => l.id === id)?.name ?? "");
  const months = (from: string, to: string | null) => {
    if (!to) return t("months.open", { from: periodWords(from, from).from });
    const w = periodWords(from, to);
    return w.to ? t("months.range", { from: w.from, to: w.to }) : t("months.one", { from: w.from });
  };
  const words = periodWords(month, month).from;
  /** A changed cost has no forms: it leads to the amount that counts now, or says that there is none. */
  const changedLater = (cost: RegularCost) => {
    const newest = newestOf(allCosts, cost, now);
    const at = cost.location_id ?? WHOLE_BUSINESS;
    const link =
      "cost" in newest
        ? {
            // the list may be showing another property than the one it moved to
            href: `${query({
              cost: newest.cost.id,
              property: costs.includes(newest.cost) ? place || undefined : undefined,
            })}#cost-${newest.cost.id}`,
            label: t("costs.openNewest"),
          }
        : newest.gone === "ended"
          ? { href: query({ new: "1", property: at, line: cost.line }), label: t("costs.addCost") }
          : null;
    return (
      <p className="text-muted-foreground mt-5">
        {t(
          "cost" in newest
            ? "costs.replaced"
            : newest.gone === "ended"
              ? "costs.replacedEnded"
              : "costs.replacedElsewhere",
        )}{" "}
        {link ? (
          <Link
            href={link.href}
            className="text-foreground inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
          >
            {link.label}
          </Link>
        ) : null}
      </p>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("costs.title")}
        description={t("costs.description")}
        actions={
          <>
            {mayOpenCash(ws, setup) ? (
              <ViewSwitch
                label={t("costs.switch.label")}
                views={[
                  {
                    href: `/app/${slug}/finance/cash-flow`,
                    label: t("costs.switch.cash"),
                    active: false,
                  },
                  { href: base, label: t("costs.switch.bills"), active: true },
                ]}
              />
            ) : null}
            {mayAdd && !adding ? (
              <Button asChild>
                <Link href={query({ new: "1" })}>
                  {t(tab === "monthly" ? "costs.addCost" : "costs.addBill")}
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      <FinanceTabs ws={ws} />
      <LinkTabs
        label={t("costs.tabs.label")}
        tabs={TABS.map((k) => ({
          href: query({ tab: k === "bills" ? undefined : k, month: undefined }),
          label: t(`costs.tabs.${k}`),
          active: tab === k,
        }))}
      />

      {places.length === 0 ? <EmptyState title={t("noProperty")} /> : null}

      {adding ? (
        <TintBox
          heading="h2"
          tone="mauve"
          title={t(tab === "monthly" ? "costs.newCost" : "costs.newBill")}
        >
          <BoxBody>
            {tab === "monthly" ? (
              <RegularCostForm
                orgSlug={slug}
                choices={choices}
                start={start}
                month={upTo(sp.month ? month : now)}
                cancel={cancel}
              />
            ) : (
              <BillForm
                orgSlug={slug}
                choices={choices}
                start={{ ...start, month: closed || sp.month ? upTo(month) : undefined }}
                capexMinPence={setup.settings.capex_min_pence}
                cancel={cancel}
              />
            )}
          </BoxBody>
        </TintBox>
      ) : null}

      {changing && !adding ? (
        <TintBox heading="h2" tone="mauve" title={t("costs.editCost", { name: changing.name })}>
          <BoxBody>
            <RegularCostForm
              key={changing.id}
              orgSlug={slug}
              choices={choices}
              cost={changing}
              start={{ last: closedIn(changing.location_id) }}
              month={now}
              cancel={cancel}
            />
          </BoxBody>
        </TintBox>
      ) : null}

      {open && !adding ? (
        <TintBox
          heading="h2"
          tone="mauve"
          title={t(editing ? "costs.editBill" : "costs.billTitle", {
            supplier: open.supplier_name,
          })}
          action={
            editing ? undefined : (
              <Link
                href={here}
                className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
              >
                {t("costs.close")}
              </Link>
            )
          }
        >
          {editing ? (
            <BoxBody>
              <BillForm
                key={open.id}
                orgSlug={slug}
                choices={choices}
                bill={open}
                capexMinPence={setup.settings.capex_min_pence}
                cancel={cancel}
              />
            </BoxBody>
          ) : (
            <BillDetail
              bill={open}
              place={name(open.location_id)}
              months={months(open.from_month, open.to_month)}
              payments={payments}
              undo={mayAdd ? slug : undefined}
            >
              {mayAdd && !open.voided_at ? (
                <>
                  {recorded ? (
                    <PayParts
                      bill={open}
                      credits={credits}
                      orgSlug={slug}
                      today={today}
                      from={setup.settings.payments_from!}
                    />
                  ) : null}
                  <BoxBody>
                    <Button asChild variant="secondary" className="self-start">
                      <Link href={query({ bill: open.id, edit: "1" })}>{t("costs.edit")}</Link>
                    </Button>
                  </BoxBody>
                  <OpenRows>
                    <OpenRow phoneFit title={t("costs.void.title")}>
                      <VoidBillForm orgSlug={slug} id={open.id} />
                    </OpenRow>
                  </OpenRows>
                </>
              ) : null}
            </BillDetail>
          )}
        </TintBox>
      ) : null}

      {places.length > 0 && !adding && !editing && !changing ? (
        <>
          <MonthBar
            month={tab === "bills" ? month : undefined}
            last={last}
            href={(m) => query({ month: m.slice(0, 7) })}
            properties={
              places.length > 1 ? [{ value: "", label: t("allProperties") }, ...places] : []
            }
            property={place}
            hidden={tab === "bills" ? { month: month.slice(0, 7) } : { tab }}
          />
          {tab === "bills" ? (
            <FromAccounts
              ws={ws}
              month={month}
              places={place ? places.filter((p) => p.value === place) : places}
            />
          ) : null}
          {tab === "bills" ? (
            <BillList
              bills={bills}
              title={t("costs.billsTitle", { month: words })}
              name={places.length > 1 ? name : null}
              months={months}
              href={(id) => query({ bill: id })}
            />
          ) : tab === "owed" ? (
            <ToPay
              recorded={recorded}
              setupHref={
                can(ws, "finance.manage") && setup.whole_business
                  ? `/app/${slug}/finance/setup?step=payments`
                  : undefined
              }
              bills={bills}
              name={places.length > 1 ? name : null}
              href={(id) => query({ bill: id })}
              orgSlug={slug}
              today={today}
              mayPay={mayAdd}
            />
          ) : (
            <CostList
              costs={costs}
              now={now}
              name={places.length > 1 ? name : null}
              months={months}
              open={typeof sp.cost === "string" ? sp.cost : undefined}
              forms={(cost) =>
                mayAdd && cost.replaced_by ? (
                  changedLater(cost)
                ) : mayAdd && isLive(cost, now) ? (
                  <div className="mt-5 flex flex-col gap-5">
                    <Button asChild variant="secondary" className="self-start">
                      <Link href={query({ cost: cost.id, edit: "1" })}>{t("costs.change")}</Link>
                    </Button>
                    <section
                      aria-label={t("costs.end.titleOf", { name: cost.name })}
                      className="flex max-w-sm flex-col gap-3"
                    >
                      <h3 className="font-bold">{t("costs.end.title")}</h3>
                      <EndCostForm
                        orgSlug={slug}
                        cost={cost}
                        month={now}
                        months={choices.months.filter(
                          (m) => m <= (closedIn(cost.location_id) ?? m),
                        )}
                      />
                    </section>
                  </div>
                ) : null
              }
            />
          )}
          <p className="text-muted-foreground -mt-3 text-sm">
            {t(setup.sees_pay ? "costs.payNoteSeen" : "costs.payNote")}
          </p>
        </>
      ) : null}
      <FootNote />
    </div>
  );
}

type Words = {
  /** The property's name; null when there is only one place, so naming it says nothing. */
  name: ((id: string | null) => string) | null;
  months: (from: string, to: string | null) => string;
};

/** A credit note takes money off, so it is shown below zero. */
const signed = (b: Bill, pence: number) => formatPence(b.is_credit ? -pence : pence);
const statusOf = (b: Bill) =>
  b.voided_at ? "voided" : b.is_capital ? "capital" : b.is_credit ? "credit" : "counted";
const TONE = {
  counted: "success",
  credit: "neutral",
  capital: "accent",
  voided: "neutral",
} as const;
const PAY_TONE = {
  paid: "success",
  part_paid: "neutral",
  unpaid: "neutral",
  late: "danger",
  before: "neutral",
} as const satisfies Record<PayState, string>;

/** Whether it is paid says more than that it counts; without payments, only what is special about it. */
async function BillWords({ bill: b, always = false }: { bill: Bill; always?: boolean }) {
  const t = await getTranslations("finance.costs");
  const status = statusOf(b);
  const pay = b.pay_state as PayState | null;
  return (
    <span className="inline-flex flex-wrap justify-end gap-1">
      {status !== "counted" || (always && !pay) ? (
        <Badge tone={TONE[status]}>{t(`status.${status}`)}</Badge>
      ) : null}
      {pay ? (
        <Badge tone={PAY_TONE[pay]}>
          {t(b.is_credit ? `creditState.${pay}` : `payState.${pay}`)}
        </Badge>
      ) : null}
    </span>
  );
}

/** Everything with something left to pay, whatever its months. Credit notes stand below: they are used on a bill. */
async function ToPay({
  recorded,
  setupHref,
  bills,
  name,
  href,
  orgSlug,
  today,
  mayPay,
}: {
  recorded: boolean;
  setupHref?: string;
  bills: Bill[];
  name: Words["name"];
  href: (id: string) => string;
  orgSlug: string;
  today: string;
  mayPay: boolean;
}) {
  const t = await getTranslations("finance.costs");
  if (!recorded)
    return (
      <TintBox heading="h2" tone="mauve" title={t("owed.startTitle")}>
        <BoxBody>
          <p className="max-w-3xl">{t(setupHref ? "owed.start" : "owed.startAsk")}</p>
          {setupHref ? (
            <Button asChild className="self-start">
              <Link href={setupHref}>{t("owed.startAction")}</Link>
            </Button>
          ) : null}
        </BoxBody>
      </TintBox>
    );
  const groups = owedGroups(bills, today);
  const credits = bills.filter((b) => b.is_credit);
  const meta = (b: Bill) =>
    [
      b.reference,
      name?.(b.location_id),
      b.due_date ? t("owed.due", { day: formatDate(b.due_date) }) : t("noDue"),
    ]
      .filter(Boolean)
      .join(", ");
  return (
    <>
      {groups.length ? (
        <PayBillsForm
          orgSlug={orgSlug}
          today={today}
          mayPay={mayPay}
          groups={groups.map((g) => ({
            key: g.key,
            pence: g.pence,
            rows: g.bills.map((b) => ({
              id: b.id,
              seen: b.seen,
              left: toPay(b),
              title: b.supplier_name,
              meta: meta(b),
              href: href(b.id),
              part: b.paid_pence! > 0,
            })),
          }))}
        />
      ) : (
        <TintBox heading="h2" tone="peach" title={t("owed.noneTitle")}>
          <BoxBody>
            <p>{t("owed.none")}</p>
          </BoxBody>
        </TintBox>
      )}
      {credits.length ? (
        <ListRows
          title={t("credit.list")}
          count={t("credit.count", { count: credits.length })}
          description={t("credit.hint")}
          tone="cream"
        >
          {credits.map((b) => (
            <ListRow
              key={b.id}
              href={href(b.id)}
              title={b.supplier_name}
              meta={meta(b)}
              trailing={formatPence(-toPay(b))}
              fullTitle
              phoneFit
            />
          ))}
        </ListRows>
      ) : null}
    </>
  );
}

/** What can be recorded about one bill, or one credit note. */
async function PayParts({
  bill: b,
  credits,
  orgSlug,
  today,
  from,
}: {
  bill: Bill;
  credits: Bill[];
  orgSlug: string;
  today: string;
  /** The month that payments started. */
  from: string;
}) {
  const t = await getTranslations("finance.costs");
  const left = b.left_pence ?? 0;
  const old = (b.due_date ?? b.bill_date) < from && b.paid_pence === 0;
  const before = b.pay_state === "before";
  const words = b.is_credit ? "credit" : "owed";
  const label = (o: Bill) =>
    [
      o.reference ?? formatDate(o.bill_date),
      t("owed.left", { amount: formatPence(toPay(o)) }),
    ].join(", ");
  return (
    <OpenRows className="rounded-none">
      {left > 0 ? (
        <OpenRow phoneFit title={t(b.is_credit ? "pay.titleBack" : "pay.titleOne")}>
          <PayOneForm
            key={b.seen}
            orgSlug={orgSlug}
            row={{ id: b.id, seen: b.seen, left }}
            today={today}
            back={b.is_credit}
          />
        </OpenRow>
      ) : null}
      {credits.length ? (
        <OpenRow phoneFit title={t(b.is_credit ? "credit.useHere" : "credit.useOne")}>
          <UseCreditForm
            key={b.seen}
            orgSlug={orgSlug}
            fixed={{ id: b.id, seen: b.seen, left, credit: b.is_credit }}
            others={credits.map((o) => ({
              id: o.id,
              seen: o.seen,
              left: toPay(o),
              label: label(o),
            }))}
          />
        </OpenRow>
      ) : null}
      {old ? (
        <OpenRow
          // Closes when the answer is saved: what it asks is then the opposite.
          key={b.pay_state}
          phoneFit
          title={t(`${words}.${before ? "oldTitle" : "oldOwed"}`)}
        >
          <div className="flex flex-col gap-4">
            <p>
              {t(`${words}.${before ? "oldBody" : "oldOwedBody"}`, { month: formatMonth(from) })}
            </p>
            <OwedForm orgSlug={orgSlug} id={b.id} owed={!before} credit={b.is_credit} />
          </div>
        </OpenRow>
      ) : null}
    </OpenRows>
  );
}

async function BillList({
  bills,
  title,
  name,
  months,
  href,
}: Words & { bills: Bill[]; title: string; href: (id: string) => string }) {
  const t = await getTranslations("finance");
  const head = {
    title,
    count: t("costs.billsCount", { count: bills.length }),
    tone: "peach",
  } as const;
  if (bills.length === 0)
    return (
      <TintBox heading="h2" title={title} tone="peach">
        <BoxBody>
          <p>{t("costs.noBills")}</p>
        </BoxBody>
      </TintBox>
    );
  const line = (b: Bill) => t(`lines.${b.line as "rent"}`);
  const area = (b: Bill) => t(`areas.${b.area as "shared"}`);
  return (
    <TintBox heading="h2" {...head}>
      <div className="border-border border-t px-2 pb-2 max-md:hidden">
        <TableScroll label={title}>
          <Table>
            <TableHeader>
              <tr>
                <TableHead>{t("costs.col.supplier")}</TableHead>
                <TableHead>{t("costs.col.line")}</TableHead>
                <TableHead>{t("costs.col.area")}</TableHead>
                {name ? <TableHead>{t("costs.col.property")}</TableHead> : null}
                <TableHead className="text-right">{t("costs.col.due")}</TableHead>
                <TableHead className="text-right">{t("costs.col.total")}</TableHead>
                <TableHead className="text-right">{t("costs.col.status")}</TableHead>
              </tr>
            </TableHeader>
            <ShowMoreRows as="tbody" columns={name ? 7 : 6}>
              {bills.map((b) => (
                <TableRow key={b.id}>
                  <TableCell>
                    <Link href={href(b.id)} className="font-bold hover:underline">
                      {b.supplier_name}
                    </Link>
                    <span className="text-muted-foreground block text-sm">
                      {[b.reference, months(b.from_month, b.to_month)].filter(Boolean).join(", ")}
                    </span>
                  </TableCell>
                  <TableCell>{line(b)}</TableCell>
                  <TableCell>{area(b)}</TableCell>
                  {name ? <TableCell>{name(b.location_id)}</TableCell> : null}
                  <TableCell className="text-right whitespace-nowrap">
                    {b.due_date ? formatDate(b.due_date) : t("costs.noDue")}
                  </TableCell>
                  <TableCell className="text-right font-bold whitespace-nowrap">
                    {signed(b, b.net_pence + b.vat_pence)}
                  </TableCell>
                  <TableCell className="text-right">
                    <BillWords bill={b} always />
                  </TableCell>
                </TableRow>
              ))}
            </ShowMoreRows>
          </Table>
        </TableScroll>
      </div>
      <ShowMoreRows
        as="ul"
        aria-label={title}
        className="divide-border border-border divide-y overflow-hidden rounded-b-[13px] border-t md:hidden"
      >
        {bills.map((b) => (
          <li key={b.id}>
            <ListRow
              href={href(b.id)}
              title={b.supplier_name}
              fullTitle
              meta={[
                line(b),
                name?.(b.location_id),
                b.due_date ? `${t("costs.col.due")} ${formatDate(b.due_date)}` : t("costs.noDue"),
              ]
                .filter(Boolean)
                .join(", ")}
              trailing={
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className="font-bold tabular-nums">
                    {signed(b, b.net_pence + b.vat_pence)}
                  </span>
                  <BillWords bill={b} />
                </span>
              }
            />
          </li>
        ))}
      </ShowMoreRows>
    </TintBox>
  );
}

async function BillDetail({
  bill: b,
  place,
  months,
  payments,
  undo,
  children,
}: {
  bill: Bill;
  place: string;
  months: string;
  payments: Payment[];
  /** The business, for somebody who may undo a payment. */
  undo?: string;
  children: React.ReactNode;
}) {
  const t = await getTranslations("finance");
  const f = (key: string) => t(`costs.facts.${key as "net"}`);
  return (
    <>
      <FactRows
        phoneFit
        facts={[
          !!b.voided_at && { label: f("voided"), value: b.void_reason, alert: true },
          { label: f("reference"), value: b.reference ?? t("costs.none") },
          { label: f("billDate"), value: formatDate(b.bill_date) },
          { label: f("dueDate"), value: b.due_date ? formatDate(b.due_date) : t("costs.noDue") },
          { label: f("net"), value: signed(b, b.net_pence) },
          { label: f("vat"), value: b.vat_pence ? signed(b, b.vat_pence) : t("costs.none") },
          { label: f("total"), value: signed(b, b.net_pence + b.vat_pence) },
          !!b.pay_state && {
            label: f("paid"),
            value: t(
              `costs.${b.is_credit ? "creditState" : "payState"}.${b.pay_state as PayState}`,
            ),
            alert: b.pay_state === "late",
          },
          !!b.paid_pence && !!b.left_pence && { label: f("left"), value: signed(b, b.left_pence) },
          { label: f("line"), value: t(`lines.${b.line as "rent"}`) },
          { label: f("area"), value: t(`areas.${b.area as "shared"}`) },
          { label: f("property"), value: place },
          isTypedPay(b.line) && { label: f("people"), value: b.people ?? t("costs.noPeople") },
          { label: f("months"), value: b.is_capital ? t("costs.status.capital") : months },
          b.one_off && { label: f("oneOff"), value: b.one_off_reason },
          !!b.note && { label: f("note"), value: b.note },
        ]}
      />
      {payments.length ? (
        <section aria-labelledby="payments">
          <h3 id="payments" className="border-border border-t px-5 pt-4 pb-2 font-bold">
            {t(b.is_credit ? "costs.credit.uses" : "costs.pay.list")}
          </h3>
          <OpenRows className="rounded-none">
            {payments.map((p) => (
              <OpenRow
                phoneFit
                key={p.id}
                title={`${formatDate(p.paid_on)}, ${
                  p.hidden
                    ? t(b.is_credit ? "costs.credit.onHidden" : "costs.credit.fromHidden")
                    : p.method === "credit"
                      ? t(b.is_credit ? "costs.credit.onBill" : "costs.credit.fromNote", {
                          reference: p.other_reference ?? t("costs.credit.noNumber"),
                        })
                      : t(`costs.pay.methods.${p.method as "bank"}`)
                }`}
                meta={[
                  p.reference,
                  p.recorded_by && t("costs.pay.by", { name: p.recorded_by }),
                  p.reversed_at && t("costs.undo.why", { reason: p.reversed_reason ?? "" }),
                ]
                  .filter(Boolean)
                  .join(", ")}
                word={
                  p.reversed_at ? (
                    <Badge>{t("costs.undo.done")}</Badge>
                  ) : (
                    <span className="tabular-nums">{formatPence(p.amount_pence)}</span>
                  )
                }
              >
                {undo && !p.reversed_at && !b.voided_at && !p.hidden ? (
                  <UndoPaymentForm orgSlug={undo} id={p.id} />
                ) : (
                  <p>
                    {t("costs.pay.recorded", {
                      amount: formatPence(p.amount_pence),
                      when: formatDateTime(p.recorded_at),
                    })}
                  </p>
                )}
              </OpenRow>
            ))}
          </OpenRows>
        </section>
      ) : null}
      {children}
    </>
  );
}

async function CostList({
  costs,
  now,
  name,
  months,
  open,
  forms,
}: Words & {
  costs: RegularCost[];
  now: string;
  open?: string;
  forms: (cost: RegularCost) => React.ReactNode;
}) {
  const t = await getTranslations("finance");
  const title = t("costs.costsTitle");
  if (costs.length === 0)
    return (
      <TintBox heading="h2" title={title} tone="peach">
        <BoxBody>
          <p>{t("costs.noCosts")}</p>
        </BoxBody>
      </TintBox>
    );
  const ended = (c: RegularCost) => c.to_month !== null && c.to_month < now;
  const current = costs.filter((c) => !ended(c));
  return (
    <TintBox
      heading="h2"
      title={title}
      count={t("costs.costsCount", { count: current.length })}
      tone="peach"
    >
      <OpenRows>
        {[...current, ...costs.filter(ended)].map((c) => (
          <OpenRow
            phoneFit
            key={c.id}
            id={`cost-${c.id}`}
            open={c.id === open}
            title={c.name}
            meta={[
              t(`lines.${c.line as "rent"}`),
              name?.(c.location_id),
              months(c.from_month, c.to_month),
            ]
              .filter(Boolean)
              .join(", ")}
            word={
              ended(c) ? (
                <Badge>{t("costs.status.ended")}</Badge>
              ) : (
                <span className="tabular-nums">{formatPence(c.net_pence)}</span>
              )
            }
          >
            <FactRows
              phoneFit
              className="border-border rounded-(--radius-box) border"
              facts={[
                { label: t("costs.col.amount"), value: formatPence(c.net_pence) },
                !!c.vat_pence && { label: t("costs.facts.vat"), value: formatPence(c.vat_pence) },
                {
                  label: t("costs.facts.paidOn"),
                  value:
                    c.pay_day === null
                      ? t("costs.costForm.notSaid")
                      : t(`costs.costForm.paidWords.${c.pay_every as 1}`, {
                          day: c.pay_day,
                          month: formatMonth(
                            `2026-${String(c.pay_month ?? 1).padStart(2, "0")}-01`,
                          ).replace(/ \d+$/, ""),
                        }),
                },
                { label: t("costs.facts.area"), value: t(`areas.${c.area as "shared"}`) },
                name && { label: t("costs.facts.property"), value: name(c.location_id) },
                isTypedPay(c.line) && {
                  label: t("costs.facts.people"),
                  value: c.people ?? t("costs.noPeople"),
                },
                { label: t("costs.facts.months"), value: months(c.from_month, c.to_month) },
                c.from_month > now && {
                  label: t("costs.col.status"),
                  value: t("costs.status.later"),
                },
              ]}
            />
            {forms(c)}
          </OpenRow>
        ))}
      </OpenRows>
    </TintBox>
  );
}
