import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/data-table";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { ShowMoreRows } from "@/components/ui/show-more";
import { TableScroll } from "@/components/ui/table-scroll";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { listMyProperties } from "@/core/properties";
import { can, getWorkspace } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import {
  loadCredits,
  loadDeliveries,
  loadJoins,
  loadPhotos,
  loadToApprove,
  pageLinks,
} from "@/modules/finance/bill-load";
import { toApproveFigure, ToApprove } from "@/modules/finance/components/bill-approval";
import { BillForm } from "@/modules/finance/components/bill-form";
import { BillWords, monthWords, signed } from "@/modules/finance/components/bill-parts";
import { BillPhoto } from "@/modules/finance/components/bill-photo";
import {
  CreditsToChase,
  NoBillYet,
  PhotosToTypeIn,
  toDoFigures,
} from "@/modules/finance/components/bills-to-do";
import type { CostChoices } from "@/modules/finance/components/cost-fields";
import { BillsInXero, SendsUnread } from "@/modules/finance/components/bills-in-xero";
import { BillsKept } from "@/modules/finance/components/bills-kept";
import { CashSwitch } from "@/modules/finance/components/cash-switch";
import { Answer } from "@/modules/finance/components/dash/headline";
import { FromAccounts } from "@/modules/finance/components/from-accounts";
import { FootNote, MonthBar } from "@/modules/finance/components/month-bar";
import { PayBillsForm } from "@/modules/finance/components/payment-forms";
import { EndCostForm, RegularCostForm } from "@/modules/finance/components/regular-cost-form";
import {
  loadBills,
  loadOwed,
  loadRegularCosts,
  loadSetup,
  type Bill,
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
import { billsGate, canSendBill } from "@/modules/finance/open";
import { owedGroups, toPay } from "@/modules/finance/payments";
import { isLive, newestOf } from "@/modules/finance/regular-costs";
import { WHOLE_BUSINESS } from "@/modules/finance/schemas";
import { loadSends } from "@/modules/finance/send-load";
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
  // Links from before a bill had its own page.
  if (typeof sp.bill === "string" && z.uuid().safeParse(sp.bill).success)
    redirect(`${base}/${sp.bill}`);
  const gate = await billsGate(ws, {
    title: t("costs.title"),
    next: tab === "bills" ? base : `${base}?tab=${tab}`,
  });
  if (gate) return gate;
  // Somebody who only approves sees the bills that wait, and nothing else of Finance.
  if (!can(ws, "finance.view")) {
    const [bills, mine] = await Promise.all([loadToApprove(ws, null), listMyProperties(ws)]);
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("bills.approve.page")} />
        <FinanceTabs ws={ws} />
        <ToApprove
          bills={bills}
          name={
            mine.length > 1
              ? (id) => (id ? (mine.find((l) => l.id === id)?.name ?? "") : t("wholeBusiness"))
              : null
          }
          href={(id) => `${base}/${id}`}
        />
        <FootNote />
      </div>
    );
  }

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
  const [photos, deliveries, credits, joins, approvals, sends] = await Promise.all([
    mayAdd && tab === "bills" ? loadPhotos(ws, location) : [],
    places.length && tab === "bills" && !adding ? loadDeliveries(ws, location) : [],
    places.length && tab === "bills" && !adding ? loadCredits(ws, location) : [],
    adding && tab === "bills" ? loadJoins(ws) : undefined,
    places.length && tab === "bills" && !adding ? loadToApprove(ws, location) : [],
    places.length && tab !== "monthly" && !adding ? loadSends(ws, location) : null,
  ]);
  const toApprove = approvals.filter((b) => place !== WHOLE_BUSINESS || b.location_id === null);
  const waiting = photos.filter((p) => p.status === "waiting");
  const photo = adding && tab === "bills" ? waiting.find((p) => p.id === sp.photo) : undefined;
  // Somebody else typed it in, or put it aside, since the list was opened.
  const photoGone = adding && typeof sp.photo === "string" && !photo;
  const pages = photo ? await pageLinks(photo.pages) : [];
  // The bill of a delivery that has none, or of the delivery that the photo was sent with.
  const asked = photo?.batch_id ?? sp.delivery;
  const delivery = joins?.deliveries.find((d) => d.batch_id === asked);
  const claim = joins?.credits.find((c) => c.id === sp.credit);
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
  const months = (from: string, to: string | null) => monthWords(t, from, to);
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

  const figures = await toDoFigures({ photos, credits, deliveries });
  if (toApprove.length)
    figures.splice(figures[0]?.key === "photos" ? 1 : 0, 0, await toApproveFigure(toApprove));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("costs.title")}
        description={t("costs.description")}
        visual={figures.length && !adding ? <Answer figures={figures} /> : undefined}
        actions={
          <>
            {canSendBill(ws) && tab === "bills" && !adding ? (
              <Button asChild variant="secondary">
                <Link href={`/app/${slug}/finance/send-bill`}>{t("bills.send.title")}</Link>
              </Button>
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
      <div>
        <CashSwitch ws={ws} setup={setup} at="bills" />
      </div>
      <LinkTabs
        label={t("costs.tabs.label")}
        tabs={TABS.map((k) => ({
          href: query({ tab: k === "bills" ? undefined : k, month: undefined }),
          label: t(`costs.tabs.${k}`),
          active: tab === k,
        }))}
      />

      {places.length === 0 ? <EmptyState title={t("noProperty")} /> : null}

      {photoGone ? <Alert tone="warning">{t("bills.photos.gone")}</Alert> : null}
      {adding ? (
        <div
          className={
            pages.length ? "grid gap-5 lg:grid-cols-[1fr_1.4fr] lg:items-start" : "flex flex-col"
          }
        >
          {pages.length ? <BillPhoto pages={pages} className="lg:sticky lg:top-4" /> : null}
          <TintBox
            heading="h2"
            tone={photo ? "peach" : "mauve"}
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
                <>
                  <BillsKept ws={ws} />
                  <BillForm
                    key={photo?.id ?? delivery?.batch_id ?? claim?.id}
                    orgSlug={slug}
                    choices={choices}
                    start={{
                      ...start,
                      place:
                        photo?.location_id ??
                        delivery?.location_id ??
                        claim?.location_id ??
                        start.place,
                      supplier: photo?.supplier ?? delivery?.supplier ?? claim?.supplier,
                      line:
                        start.line ??
                        lines.find((l) => l.key === (claim ? "stock_food" : delivery?.line))?.key,
                      credit: !!claim,
                      month: !photo && (closed || sp.month) ? upTo(month) : undefined,
                    }}
                    capexMinPence={setup.settings.capex_min_pence}
                    photo={photo?.id}
                    uploader={{ orgId: ws.organisation.id, userId: ws.user.id }}
                    joins={joins}
                    chosen={[delivery?.batch_id, claim?.id].filter((v) => v !== undefined)}
                    cancel={cancel}
                  />
                </>
              )}
            </BoxBody>
          </TintBox>
        </div>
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

      {places.length > 0 && !adding && !changing ? (
        <>
          {tab === "owed" ? <BillsKept ws={ws} at="owed" /> : null}
          {toApprove.length || photos.length || deliveries.length || credits.length ? (
            <div
              className={
                toApprove.length + deliveries.length && photos.length + credits.length
                  ? "grid gap-5 lg:grid-cols-[1.55fr_1fr] lg:items-start"
                  : "flex flex-col gap-5"
              }
            >
              {/* On a phone what waits for a person comes first: bills, then photos, then deliveries. */}
              {toApprove.length + deliveries.length ? (
                <div className="flex min-w-0 flex-col gap-5 max-lg:contents">
                  {toApprove.length ? (
                    <div className="min-w-0">
                      <ToApprove
                        bills={toApprove}
                        name={places.length > 1 ? name : null}
                        href={(id) => `${base}/${id}`}
                      />
                    </div>
                  ) : null}
                  {deliveries.length ? (
                    <div className="min-w-0 max-lg:order-last">
                      <NoBillYet
                        deliveries={deliveries}
                        name={places.length > 1 ? name : null}
                        href={mayAdd ? (id) => query({ new: "1", delivery: id }) : undefined}
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}
              {photos.length || credits.length ? (
                <div className="flex min-w-0 flex-col gap-5">
                  {photos.length ? (
                    <PhotosToTypeIn
                      photos={photos}
                      orgSlug={slug}
                      name={places.length > 1 ? name : null}
                      href={(id) => query({ new: "1", photo: id })}
                    />
                  ) : null}
                  {credits.length ? (
                    <CreditsToChase
                      credits={credits}
                      name={places.length > 1 ? name : null}
                      bill={(id) => `${base}/${id}`}
                      href={mayAdd ? (id) => query({ new: "1", credit: id }) : undefined}
                    />
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
          {sends && tab === "bills" ? (
            <BillsInXero sends={sends} orgSlug={slug} href={(id) => `${base}/${id}`} />
          ) : null}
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
              href={(id) => `${base}/${id}`}
            />
          ) : tab === "owed" ? (
            <ToPay
              unread={<SendsUnread sends={sends} />}
              inBooks={sends?.in_books ?? []}
              recorded={recorded}
              setupHref={
                can(ws, "finance.manage") && setup.whole_business
                  ? `/app/${slug}/finance/setup?step=payments`
                  : undefined
              }
              bills={bills}
              name={places.length > 1 ? name : null}
              href={(id) => `${base}/${id}`}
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
  inBooks,
  unread,
}: {
  /** Bills that are in the accounting software too. */
  inBooks: string[];
  unread: React.ReactNode;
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
      {unread}
      {groups.length ? (
        <PayBillsForm
          inBooks={inBooks}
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
              waits: b.approval !== "not_needed" && b.approval !== "approved",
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
