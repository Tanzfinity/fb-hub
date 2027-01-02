import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { listMyProperties } from "@/core/properties";
import { formatPence } from "@/core/money";
import { can, getWorkspace } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { joinable } from "@/modules/finance/bill-check";
import { canApproveIt, loadBill, loadJoins, pageLinks } from "@/modules/finance/bill-load";
import { BillApproval, PhoneAmount } from "@/modules/finance/components/bill-approval";
import { APPROVE_FORM } from "@/modules/finance/components/bill-approval-form-id";
import { SendBackButton } from "@/modules/finance/components/bill-approval-forms";
import {
  OrderedArrivedBilled,
  WhatItDoes,
  WhatToDo,
} from "@/modules/finance/components/bill-check";
import { CheckForm } from "@/modules/finance/components/bill-check-forms";
import { JoinForm } from "@/modules/finance/components/bill-join";
import { BillForm, VoidBillForm } from "@/modules/finance/components/bill-form";
import { BillDetail, monthWords, PayParts } from "@/modules/finance/components/bill-parts";
import { BillPhoto } from "@/modules/finance/components/bill-photo";
import { BillInXero } from "@/modules/finance/components/bill-sending";
import { FootNote } from "@/modules/finance/components/month-bar";
import { loadOwed, loadPayments, loadSetup } from "@/modules/finance/data";
import { monthOptions } from "@/modules/finance/months";
import { billsGate } from "@/modules/finance/open";
import { creditsFor } from "@/modules/finance/payments";
import { WHOLE_BUSINESS } from "@/modules/finance/schemas";
import { loadSending } from "@/modules/finance/send-load";
import { asksBooks, xeroUrl } from "@/modules/finance/sends";
import { billLines } from "@/modules/finance/setup";
import { cn } from "@/lib/utils";

/** No supplier or number here: a page title is kept in the browser's history. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.bills.one");
  return { title: t("title") };
}

/** One bill: its photo beside its facts, and what a person can do about it (drawing 3). */
export default async function BillPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/costs/[bill]">) {
  const { orgSlug, bill: id } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("finance");
  const tc = await getTranslations("common");
  const slug = ws.organisation.slug;
  const list = `/app/${slug}/finance/costs`;
  const here = `${list}/${id}`;
  if (!z.uuid().safeParse(id).success) notFound();
  const gate = await billsGate(ws, { title: t("bills.one.title"), next: here });
  if (gate) return gate;
  // Somebody who only approves bills sees the bill, and nothing else of Finance.
  const [bill, setup] = await Promise.all([
    loadBill(ws, id),
    can(ws, "finance.view") ? loadSetup(ws) : null,
  ]);
  if (!bill) notFound();

  const today = londonToday();
  const recorded = !!setup && setup.settings.payments_from !== null;
  const lines = setup ? billLines(setup) : [];
  const shown = new Set(lines.map((l) => l.key));
  const mayChange =
    !!setup &&
    can(ws, "finance.bills") &&
    !bill.voided_at &&
    shown.has(bill.line) &&
    (bill.location_id === null
      ? setup.whole_business
      : setup.locations.some((l) => l.id === bill.location_id));
  const editing = mayChange && sp.edit === "1";
  const checking = mayChange && !editing && sp.check === "1" && bill.lines.length > 0;
  const mayJoin = mayChange && !editing && !bill.is_capital && bill.location_id !== null;
  const [links, payments, owed, joins, sending] = await Promise.all([
    pageLinks(bill.pages),
    recorded ? loadPayments(ws, bill.id) : [],
    // A credit note may be for another property than the bill.
    mayChange && recorded && bill.left_pence ? loadOwed(ws, null) : [],
    mayJoin ? loadJoins(ws) : null,
    loadSending(ws, bill.id),
  ]);
  const inXero = sending && xeroUrl(sending);
  const of = {
    supplier: bill.supplier_name,
    place: bill.location_id ?? "",
    line: bill.line,
    credit: bill.is_credit,
  };
  const beside = bill.lines.length > 0 || bill.repair !== null;
  // Those it has already are not in the list of what is open.
  const could =
    !joins || beside || bill.closes.length > 0
      ? 0
      : bill.is_credit
        ? joinable(joins.credits, of.supplier, of.place).length
        : bill.line === "repairs"
          ? joins.repairs.filter((r) => r.location_id === of.place).length
          : joinable(joins.deliveries, of.supplier, of.place).length;
  const credits = creditsFor(
    bill,
    owed.filter((b) => shown.has(b.line)),
  );
  const place =
    bill.location_id === null
      ? t("wholeBusiness")
      : ((setup
          ? [...setup.locations, ...setup.closed_locations]
          : await listMyProperties(ws)
        ).find((l) => l.id === bill.location_id)?.name ?? "");
  const approves = can(ws, "finance.approve_bills");
  const reading = !editing && !checking;
  const decides = approves && reading && !bill.voided_at && canApproveIt(bill);
  const sendsBack =
    approves &&
    reading &&
    !bill.voided_at &&
    bill.approval === "waiting" &&
    !["cant", "author", "alone"].includes(bill.why);
  const total = bill.net_pence + bill.vat_pence;
  const title = t(
    `bills.one.${bill.is_credit ? "credit" : "bill"}${bill.reference ? "" : "NoNumber"}`,
    { supplier: bill.supplier_name, reference: bill.reference ?? "" },
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={editing ? t("costs.editBill", { supplier: bill.supplier_name }) : title}
        eyebrow={[
          place,
          [
            t("bills.one.dated", { day: formatDate(bill.bill_date) }),
            bill.due_date && t("bills.one.due", { day: formatDate(bill.due_date) }),
          ]
            .filter(Boolean)
            .join(", "),
          bill.typed_by && t("bills.one.typedBy", { name: bill.typed_by }),
        ]
          .filter(Boolean)
          .join(". ")}
        back={{ href: `${list}?month=${bill.from_month.slice(0, 7)}`, label: t("bills.one.back") }}
        actions={
          <>
            {mayChange && !editing ? (
              <Button asChild variant="secondary">
                <Link href={`${here}?edit=1`}>{t("costs.edit")}</Link>
              </Button>
            ) : null}
            {inXero ? (
              <Button asChild variant="secondary">
                <a href={inXero} target="_blank" rel="noreferrer">
                  {t("sends.open")}
                </a>
              </Button>
            ) : null}
            {sendsBack ? <SendBackButton /> : null}
            {decides ? (
              <Button type="submit" form={APPROVE_FORM} className="max-lg:hidden">
                {t("bills.approve.approve", {
                  amount: formatPence(bill.is_credit ? -total : total),
                })}
              </Button>
            ) : null}
          </>
        }
      />
      <FinanceTabs ws={ws} />
      <div
        className={
          links.length ? "grid gap-5 lg:grid-cols-[1fr_1.75fr] lg:items-start" : "flex flex-col"
        }
      >
        {links.length ? (
          <div
            id="bill-photo"
            // On the phone of somebody who approves, the amount, the check and the buttons come first.
            className={cn("scroll-mt-24 lg:sticky lg:top-4", decides && "max-lg:order-last")}
          >
            <BillPhoto pages={links} />
          </div>
        ) : null}
        <div className="flex min-w-0 flex-col gap-5">
          {decides ? <PhoneAmount bill={bill} /> : null}
          {editing && setup ? (
            <TintBox heading="h2" tone="peach" title={title}>
              <BoxBody>
                <BillForm
                  key={bill.seen}
                  orgSlug={slug}
                  choices={{
                    places: [
                      ...setup.locations.map((l) => ({ value: l.id, label: l.name })),
                      ...(setup.whole_business
                        ? [{ value: WHOLE_BUSINESS, label: t("wholeBusiness") }]
                        : []),
                    ],
                    companies: setup.companies.filter((c) => !c.archived),
                    lines,
                    months: monthOptions(today, 24, setup.months_ahead),
                  }}
                  bill={bill}
                  capexMinPence={setup.settings.capex_min_pence}
                  uploader={{ orgId: ws.organisation.id, userId: ws.user.id }}
                  cancel={
                    <Button asChild variant="secondary" size="lg">
                      <Link href={here}>{tc("cancel")}</Link>
                    </Button>
                  }
                />
              </BoxBody>
            </TintBox>
          ) : checking ? (
            <TintBox heading="h2" tone="peach" title={t("bills.check.title")}>
              <BoxBody>
                <CheckForm
                  key={bill.seen}
                  orgSlug={slug}
                  bill={{ id: bill.id, seen: bill.seen, net_pence: bill.net_pence }}
                  lines={bill.lines}
                  cancel={
                    <Button asChild variant="secondary" size="lg">
                      <Link href={here}>{tc("cancel")}</Link>
                    </Button>
                  }
                />
              </BoxBody>
            </TintBox>
          ) : bill.lines.length ? (
            <>
              <OrderedArrivedBilled
                bill={bill}
                action={
                  mayChange ? (
                    <Link
                      href={`${here}?check=1`}
                      className="text-accent-text inline-flex min-h-11 items-center font-bold underline-offset-4 hover:underline"
                    >
                      {t("bills.check.change")}
                    </Link>
                  ) : undefined
                }
              />
              <WhatToDo
                bill={bill}
                orgSlug={slug}
                base={list}
                askOver={bill.ask_over_pence}
                mayDecide={mayChange}
                mayCost={mayChange && can(ws, "stock.manage")}
              />
            </>
          ) : null}
          {reading ? (
            <BillApproval bill={bill} orgSlug={slug} mayAnswer={mayChange} approves={approves} />
          ) : null}
          {sending && reading ? (
            <BillInXero
              orgSlug={slug}
              sending={sending}
              supplier={bill.supplier_name}
              voided={bill.voided_at !== null}
              paidHere={
                bill.left_pence === 0 &&
                payments.some((p) => !p.reversed_at && !["xero", "credit"].includes(p.method ?? ""))
              }
            />
          ) : null}
          {beside && reading && !bill.voided_at ? <WhatItDoes bill={bill} /> : null}
          {reading ? (
            <TintBox heading="h2" tone="peach" title={t("bills.one.about")}>
              <BillDetail
                bill={bill}
                place={place}
                months={monthWords(t, bill.from_month, bill.to_month)}
                payments={payments}
                undo={mayChange ? slug : undefined}
                sent={bill.sent}
              >
                {mayChange ? (
                  <>
                    {recorded ? (
                      <PayParts
                        bill={bill}
                        credits={credits}
                        orgSlug={slug}
                        today={today}
                        from={setup!.settings.payments_from!}
                        inBooks={asksBooks(sending)}
                      />
                    ) : null}
                    <OpenRows>
                      {could && joins ? (
                        <OpenRow
                          phoneFit
                          title={t(
                            `bills.check.${bill.is_credit ? "joinCredit" : bill.line === "repairs" ? "joinRepair" : "joinDelivery"}`,
                          )}
                        >
                          <JoinForm orgSlug={slug} bill={bill} joins={joins} of={of} />
                        </OpenRow>
                      ) : null}
                      <OpenRow phoneFit title={t("costs.void.title")}>
                        <VoidBillForm orgSlug={slug} id={bill.id} />
                      </OpenRow>
                    </OpenRows>
                  </>
                ) : null}
              </BillDetail>
            </TintBox>
          ) : null}
        </div>
      </div>
      <FootNote />
    </div>
  );
}
