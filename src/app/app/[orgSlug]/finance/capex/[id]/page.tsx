import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ActionRow, BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { listPeople } from "@/core/people";
import { can, getWorkspace, type Workspace } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { yearName } from "@/modules/finance/budget";
import { buyingPlaces, capexView } from "@/modules/finance/capex-page";
import { lifeWords } from "@/modules/finance/capex-words";
import { BillsKept } from "@/modules/finance/components/bills-kept";
import { Answer } from "@/modules/finance/components/dash/headline";
import { Payback } from "@/modules/finance/components/payback";
import { PurchaseForm } from "@/modules/finance/components/purchase-form";
import {
  ApproveForm,
  AskMoreForm,
  DecideMoreForm,
  EndOrderForm,
  LinkBillForm,
  MoveForm,
  OrderForm,
  ReviewForm,
  StillNeededForm,
  UnlinkBillForm,
} from "@/modules/finance/components/purchase-steps";
import { addMonths, formatMonth, monthOf, monthOptions } from "@/modules/finance/months";
import { pounds } from "@/modules/finance/dash-words";
import { capexGate } from "@/modules/finance/open";
import type { Say } from "@/modules/finance/pl-words";
import {
  loadLinkableBills,
  loadOwned,
  loadPurchase,
  loadPurchases,
  loadPurchaseYear,
  type PurchaseDetail,
} from "@/modules/finance/purchase-load";
import {
  capexOrRepair,
  ifApproved,
  monthlyDepreciation,
  needsPayback,
  payback,
  REPAIR_QUESTIONS,
  stepsOf,
} from "@/modules/finance/purchases";
import { cn } from "@/lib/utils";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.capex");
  return { title: t("title") };
}

type T = Awaited<ReturnType<typeof getTranslations<"finance.capex">>>;
type On = { orgSlug: string; id: string; seen: number };

/** One big purchase: where it is, what it costs so far, whether it is worth it, and the next step (drawing 3). */
export default async function PurchasePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/capex/[id]">) {
  const { orgSlug, id } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("finance.capex");
  const say = (await getTranslations("finance")) as unknown as Say;
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/finance/capex`;
  const here = `${base}/${id}`;
  const gate = await capexGate(ws, { title: t("title"), next: here });
  if (gate) return gate;
  const p = await loadPurchase(ws, id);
  if (!p) notFound();

  const back = { href: base, label: t("title") };
  if (sp.edit === "1" && p.can_change && p.stage === "draft") {
    const [{ places, year }, people] = await Promise.all([
      capexView(ws, { property: "all", year: p.planned_month }),
      listPeople(ws),
    ]);
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("form.editTitle", { name: p.name })} back={back} />
        <FinanceTabs ws={ws} />
        <PurchaseForm
          orgSlug={slug}
          saved={p}
          choices={{
            places: buyingPlaces(places, year.whole, say("wholeBusiness")),
            months: monthOptions(londonToday(), 12, 24),
            items: year.items,
            people: people.map((x) => ({ id: x.userId, name: x.name })),
          }}
          cancel={
            <Button asChild variant="secondary" size="lg">
              <Link href={here}>{t("form.cancel")}</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const { nameOf, year: thisYear } = await capexView(ws, { property: "all" });
  const place =
    p.location_id === null ? say("wholeBusiness") : (nameOf(p.location_id) ?? say("propertyLabel"));
  const on: On = { orgSlug: slug, id: p.id, seen: p.revision };
  const today = londonToday();
  const live = ["approved", "ordered", "in_use"].includes(p.stage);
  const orders = p.can_change && live;
  const bills = p.can_change && (live || p.stage === "cancelled");
  const linkable = bills ? await loadLinkableBills(ws, p.id) : [];
  // In use and not in the list of what the business owns: its depreciation counts from there.
  const listIt =
    p.can_change &&
    (p.stage === "in_use" || p.stage === "closed") &&
    thisYear.assets_from !== null &&
    !(await loadOwned(ws, p.location_id)).some((a) => a.purchase_id === p.id);
  const deciding = p.stage === "asked" || p.more_pence !== null;
  const worth = needsPayback(p.kind);
  const back1 = payback(p.cost_pence, p.yearly_benefit_pence);
  const back2 = payback(p.cost_pence, p.yearly_benefit_pence, 30);
  const paid = thisYear.payments_from === null ? null : p.cost.paid;
  const budget =
    p.budget_pence === null
      ? t("detail.expectedNoBudget")
      : t("detail.expectedNote", { amount: pounds(p.budget_pence) });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={p.name}
        eyebrow={[
          t("detail.eyebrow", { place, kind: t(`kinds.${p.kind}`) }),
          p.needed_by
            ? t("detail.neededBy", { date: formatDate(p.needed_by) })
            : t("detail.plannedFor", { month: formatMonth(p.planned_month) }),
        ].join(" ")}
        back={back}
        actions={
          <>
            {orders ? (
              <Button asChild>
                <Link href={`${here}?open=order#orders`}>{t("detail.addOrder")}</Link>
              </Button>
            ) : null}
            {bills ? (
              <Button asChild variant="secondary">
                <Link href={`${here}?open=bill#bills`}>{t("detail.linkBill")}</Link>
              </Button>
            ) : null}
            {p.stage === "draft" && p.can_change ? (
              <Button asChild variant="secondary">
                <Link href={`${here}?edit=1`}>{t("detail.change")}</Link>
              </Button>
            ) : null}
          </>
        }
      />
      <FinanceTabs ws={ws} />
      <BillsKept ws={ws} at="capex" />
      <Answer
        figures={[
          {
            key: "expected",
            label: t("detail.expected"),
            value: pounds(p.cost.expected),
            note: budget,
          },
          p.approved_pence === null
            ? {
                key: "approved",
                label: t("detail.approved"),
                value: t("detail.notApproved"),
                note: t("detail.costNote", {
                  amount: pounds(p.cost_pence + p.contingency_pence),
                }),
              }
            : {
                key: "approved",
                label: t("detail.approved"),
                value: pounds(p.approved_pence),
                note: t("detail.approvedNote"),
              },
          {
            key: "paid",
            label: t("detail.paid"),
            value: paid === null ? t("figures.paidNone") : pounds(paid),
            note: t("detail.paidNote", { count: p.bills.length }),
          },
          back1 && back2
            ? {
                key: "payback",
                label: t("detail.payback"),
                value: t("detail.years", { years: back1.years }),
                note: t("detail.paybackNote", { years: back2.years }),
              }
            : {
                key: "payback",
                label: t("detail.payback"),
                value: t(worth ? "detail.paybackNone" : "detail.paybackNotAsked"),
                note: t(worth ? "detail.paybackNoneNote" : "detail.paybackNotAskedNote"),
              },
        ]}
      />
      <Steps t={t} p={p} />
      {deciding ? <Decide ws={ws} t={t} p={p} on={on} place={place} /> : null}
      <Next
        t={t}
        p={p}
        on={on}
        today={today}
        open={sp.open}
        listIt={listIt ? `${base}/items?property=${p.location_id ?? "all"}&add=${p.id}` : null}
      />
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <TintBox heading="h2" tone="mauve" title={t("cost.title")}>
          <FactRows
            phoneFit
            facts={[
              p.approved_pence !== null && {
                label: p.contingency_pence
                  ? `${t("cost.approved")}, ${t("detail.contingency", { amount: formatPence(p.contingency_pence) })}`
                  : t("cost.approved"),
                value: formatPence(p.approved_pence),
              },
              { label: t("cost.billed"), value: formatPence(p.cost.billed) },
              { label: t("cost.onOrder"), value: formatPence(p.cost.on_order) },
              { label: t("cost.still"), value: formatPence(p.cost.still_needed) },
              {
                label: <strong>{t("cost.expected")}</strong>,
                value: formatPence(p.cost.expected),
                alert: p.approved_pence !== null && p.cost.expected > p.approved_pence,
              },
              {
                label: t("cost.paid"),
                value: paid === null ? t("cost.notRecorded") : formatPence(paid),
              },
            ]}
          />
          {p.expected_typed && p.expected_at ? (
            <p className="text-muted-foreground border-border border-t px-5 py-3 text-sm">
              {t("cost.typed", {
                name: p.expected_by ?? t("history.somebody"),
                date: formatDate(p.expected_at),
              })}
            </p>
          ) : null}
          {p.can_change && (p.stage === "approved" || p.stage === "ordered") ? (
            <OpenRows>
              <OpenRow title={t("cost.change")}>
                <StillNeededForm {...on} amount={p.expected_typed ? p.cost.still_needed : null} />
              </OpenRow>
            </OpenRows>
          ) : null}
        </TintBox>
        <Worth t={t} say={say} p={p} on={on} />
      </div>
      <Orders t={t} p={p} on={on} today={today} may={orders} open={sp.open === "order"} />
      <TintBox
        id="bills"
        className="scroll-mt-24"
        heading="h2"
        tone="cream"
        title={t("bill.title")}
        count={p.bills.length || undefined}
      >
        {p.bills.length ? null : (
          <BoxBody>
            <p>{t("bill.none")}</p>
          </BoxBody>
        )}
        {p.bills.length || bills ? (
          <OpenRows>
            {p.bills.map((b) => (
              <ActionRow
                key={b.id}
                phoneFit
                title={b.supplier_name}
                meta={[
                  formatDate(b.bill_date),
                  b.reference,
                  b.is_credit && t("bill.credit"),
                  b.pay_state && t(`bill.states.${b.pay_state}`),
                ]
                  .filter(Boolean)
                  .join(". ")}
                word={formatPence(b.is_credit ? -b.net_pence : b.net_pence)}
              >
                {bills ? (
                  <UnlinkBillForm orgSlug={slug} bill={b.id} supplier={b.supplier_name} />
                ) : null}
              </ActionRow>
            ))}
            {bills ? (
              <OpenRow title={t("bill.add")} open={sp.open === "bill"}>
                {linkable.length ? (
                  <LinkBillForm
                    orgSlug={slug}
                    id={p.id}
                    bills={linkable}
                    orders={p.orders.filter((o) => o.ended_how === null)}
                  />
                ) : (
                  <div className="flex flex-col gap-2">
                    <p>{t("bill.nothing")}</p>
                    {can(ws, "finance.view") ? (
                      <Link
                        href={`/app/${slug}/finance/costs`}
                        className="text-accent-text inline-flex min-h-11 items-center self-start font-semibold hover:underline"
                      >
                        {t("bill.addBill")}
                      </Link>
                    ) : null}
                  </div>
                )}
              </OpenRow>
            ) : null}
          </OpenRows>
        ) : null}
      </TintBox>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <TintBox heading="h2" tone="peach" title={t("quotes.title")}>
          {p.quotes.length ? (
            <OpenRows>
              {p.quotes.map((q, i) => (
                <ActionRow
                  key={i}
                  title={q.supplier_name}
                  meta={[q.note, q.chosen && t("quotes.chosen")].filter(Boolean).join(". ")}
                  word={formatPence(q.net_pence)}
                />
              ))}
            </OpenRows>
          ) : (
            <BoxBody>
              <p>{t("quotes.none")}</p>
            </BoxBody>
          )}
        </TintBox>
        <TintBox heading="h2" tone="cream" title={t("repair.title")}>
          {p.repair_answers ? (
            <>
              <FactRows
                facts={REPAIR_QUESTIONS.map((q) => ({
                  label: <span className="break-words">{t(`questions.${q}`)}</span>,
                  value: (
                    <span className="whitespace-nowrap">
                      {t(p.repair_answers![q] ? "form.yes" : "form.no")}
                    </span>
                  ),
                }))}
                className="[&_dd]:shrink-0 [&_dt]:min-w-0 [&_dt]:shrink"
              />
              <BoxBody>
                <p>
                  {t("suggest.title")}{" "}
                  <strong>{t(`suggest.${capexOrRepair(p.repair_answers) ?? "none"}`)}</strong>
                </p>
                {p.repair_choice_reason ? (
                  <p>
                    <span className="font-semibold">{t("repair.chose")}:</span>{" "}
                    {p.repair_choice_reason}
                  </p>
                ) : null}
                <p className="text-muted-foreground text-sm">{t("repair.accountant")}</p>
              </BoxBody>
            </>
          ) : (
            <BoxBody>
              <p>{t("repair.none")}</p>
            </BoxBody>
          )}
        </TintBox>
      </div>
      <History t={t} p={p} />
      <p className="text-muted-foreground text-sm">{t("foot")}</p>
    </div>
  );
}

function Steps({ t, p }: { t: T; p: PurchaseDetail }) {
  return (
    <TintBox heading="h2" tone="cream" title={t("steps.title")}>
      <ol className="border-border flex flex-col gap-2 border-t px-5 py-4 md:flex-row md:gap-0">
        {stepsOf(p.stage).map((s, i) => (
          <li
            key={s.key}
            aria-current={s.state === "now" ? "step" : undefined}
            className="flex items-center gap-2.5 md:flex-1"
          >
            <span
              aria-hidden
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-full border-[1.5px] text-sm font-bold",
                s.state === "now"
                  ? "bg-ink text-ink-foreground border-transparent"
                  : s.state === "done"
                    ? "bg-tint border-primary"
                    : "border-input text-muted-foreground",
              )}
            >
              {i + 1}
            </span>
            <span className={cn(s.state === "now" && "font-bold")}>
              {t(`steps.${s.key as "asked"}`)}
              <span className="text-muted-foreground font-normal max-md:ml-1.5 md:sr-only">
                {" "}
                {t(`steps.${s.state}`)}
              </span>
            </span>
          </li>
        ))}
      </ol>
      {p.reason ? (
        <BoxBody>
          <p className="max-w-3xl whitespace-pre-line">{p.reason}</p>
        </BoxBody>
      ) : null}
    </TintBox>
  );
}

/** For the person who decides: the year's budget with this in it, and what would be left. */
async function Decide({
  ws,
  t,
  p,
  on,
  place,
}: {
  ws: Workspace;
  t: T;
  p: PurchaseDetail;
  on: On;
  place: string;
}) {
  const own = await loadPurchaseYear(ws, p.location_id, p.planned_month);
  // The budget is for the whole business: somebody who covers it sees the request beside all of it.
  const all = own.total === null && own.whole_budget && own.whole;
  const year = all ? await loadPurchaseYear(ws, null, p.planned_month) : own;
  const rows = await loadPurchases(ws, all ? null : p.location_id, year.year);
  const asks = p.stage === "asked";
  // The most it can cost: what is approved holds the money for surprises.
  const amount = asks ? p.cost_pence + p.contingency_pence : p.more_pence!;
  const sum = ifApproved(rows, year.total, p.id, amount);
  const name = yearName(year.year);
  const may = asks ? p.can_approve : p.can_approve_more;
  const share = p.budget_pence === null && asks;
  return (
    <TintBox
      heading="h2"
      tone="peach"
      title={asks ? t("decide.title") : t("more.waiting", { amount: formatPence(amount) })}
      count={all ? t("everyProperty") : place}
    >
      {!asks ? (
        <BoxBody>
          <p>
            {t("more.by", {
              name: p.more_by ?? t("history.somebody"),
              reason: p.more_reason ?? "",
            })}
          </p>
        </BoxBody>
      ) : null}
      {year.total === null ? (
        <BoxBody>
          <p className="font-semibold">
            {t(year.whole_budget ? "decide.budgetWhole" : "decide.noBudgetYear", { year: name })}
          </p>
        </BoxBody>
      ) : null}
      <FactRows
        phoneFit
        facts={[
          sum.budget !== null && {
            label: t("decide.budget", { year: name }),
            value: formatPence(sum.budget),
          },
          { label: t("decide.agreed"), value: formatPence(sum.agreed) },
          {
            label:
              asks && p.contingency_pence
                ? `${t("decide.this")}, ${t("detail.contingency", { amount: formatPence(p.contingency_pence) })}`
                : t("decide.this"),
            value: formatPence(amount),
          },
          { label: t("decide.others"), value: formatPence(sum.others) },
          sum.left !== null && {
            label: <strong>{t(sum.left < 0 ? "decide.short" : "decide.left")}</strong>,
            value: formatPence(Math.abs(sum.left)),
            alert: sum.left < 0,
          },
          asks &&
            p.today_pence !== null && {
              label: t("decide.today"),
              value: formatPence(p.today_pence),
            },
          asks && !!p.benefit_how && { label: t("decide.how"), value: p.benefit_how },
          asks &&
            needsPayback(p.kind) && {
              label: t("decide.lookBack"),
              value: p.look_back_name ?? t("decide.nobody"),
            },
        ]}
      />
      <BoxBody>
        {share && year.total !== null ? (
          <p className="font-semibold">{t("decide.noBudget")}</p>
        ) : null}
        {may === "none" ? <p>{t("act.waits")}</p> : null}
        {may === "own" ? <p>{t(asks ? "act.own" : "more.own")}</p> : null}
        {may === "yes" || may === "alone" ? (
          asks ? (
            <div className="grid gap-6 md:grid-cols-2">
              <ApproveForm {...on} amount={amount} />
              <MoveForm
                {...on}
                to="refused"
                button={t("act.refuse")}
                why={t("act.refuseWhy")}
                quiet
              />
            </div>
          ) : (
            <DecideMoreForm {...on} amount={amount} />
          )
        ) : null}
      </BoxBody>
    </TintBox>
  );
}

/** The steps that the person who asked can take from here. */
function Next({
  t,
  p,
  on,
  today,
  open,
  listIt,
}: {
  t: T;
  p: PurchaseDetail;
  on: On;
  today: string;
  open: unknown;
  listIt: string | null;
}) {
  if (!p.can_change) return null;
  const step = (key: string, title: string, form: React.ReactNode, hint?: string) => (
    <OpenRow key={key} title={title} meta={hint} open={open === key}>
      {form}
    </OpenRow>
  );
  const s = p.stage;
  const live = s === "approved" || s === "ordered";
  const pending = p.more_pence !== null;
  const rows = [
    listIt && (
      <ActionRow key="list" title={t("act.listIt")} meta={t("act.listItHint")}>
        <Button asChild variant="secondary">
          <Link href={listIt}>{t("items.add")}</Link>
        </Button>
      </ActionRow>
    ),
    s === "draft" &&
      step(
        "send",
        t("act.send"),
        <MoveForm {...on} to="asked" button={t("act.send")} />,
        t("act.sendHint"),
      ),
    s === "asked" &&
      step("back", t("act.back"), <MoveForm {...on} to="draft" button={t("act.back")} />),
    s === "refused" &&
      step(
        "back",
        t("act.reopenDraft"),
        <MoveForm {...on} to="draft" button={t("act.reopenDraft")} />,
      ),
    live &&
      !pending &&
      step(
        "use",
        t("act.inUse"),
        <MoveForm {...on} to="in_use" button={t("act.inUse")} on={today} />,
      ),
    s === "in_use" &&
      !pending &&
      step(
        "close",
        t("act.close"),
        <MoveForm {...on} to="closed" button={t("act.close")} />,
        t("act.closeHint"),
      ),
    (live || s === "in_use") && !pending && step("more", t("more.ask"), <AskMoreForm {...on} />),
    s === "closed" &&
      step(
        "again",
        t("act.openAgain"),
        <MoveForm
          {...on}
          to="in_use"
          button={t("act.openAgain")}
          why={t("act.openAgainWhy")}
          quiet
        />,
      ),
    ["draft", "asked", "refused", "approved", "ordered"].includes(s) &&
      !pending &&
      step(
        "cancel",
        t("act.cancel"),
        <MoveForm {...on} to="cancelled" button={t("act.cancel")} why={t("act.cancelWhy")} quiet />,
        live ? t("act.cancelHint") : undefined,
      ),
  ].filter(Boolean);
  return rows.length ? (
    <TintBox heading="h2" tone="mauve" title={t("act.title")}>
      <OpenRows>{rows}</OpenRows>
    </TintBox>
  ) : null;
}

function Worth({ t, say, p, on }: { t: T; say: Say; p: PurchaseDetail; on: On }) {
  const judged = needsPayback(p.kind);
  const used = p.stage === "in_use" || p.stage === "closed";
  const left = ([6, 12] as const).filter((n) => !p.reviews.some((r) => r.months === n));
  const month = monthlyDepreciation(p.cost_pence, p.life_months);
  return (
    <TintBox heading="h2" tone="peach" title={t("worth.title")}>
      {judged && p.yearly_benefit_pence ? (
        <Payback
          cost={p.cost_pence}
          yearly={p.yearly_benefit_pence}
          lifeMonths={p.life_months}
          more
        />
      ) : (
        <BoxBody>
          <p>{t(judged ? "worth.no" : "worth.notJudged")}</p>
          {month !== null && p.life_months ? (
            <p>
              {t("worth.depreciation", { life: lifeWords(say, p.life_months) })}:{" "}
              <strong>{formatPence(month)}</strong>
            </p>
          ) : null}
        </BoxBody>
      )}
      {judged ? (
        <FactRows
          phoneFit
          facts={[
            {
              label: t("worth.lookBack"),
              value: p.in_use_from
                ? formatMonth(addMonths(monthOf(p.in_use_from), 6))
                : t("worth.lookBackWhen"),
            },
            { label: t("decide.lookBack"), value: p.look_back_name ?? t("decide.nobody") },
            // What the look back is compared with; the box for the decision holds them before that.
            p.stage !== "asked" &&
              p.today_pence !== null && {
                label: t("decide.today"),
                value: formatPence(p.today_pence),
              },
            p.stage !== "asked" &&
              !!p.benefit_how && { label: t("decide.how"), value: p.benefit_how },
            ...p.reviews.map((r) => ({
              label: t("review.months", { months: r.months }),
              value: formatPence(r.benefit_pence),
            })),
          ]}
        />
      ) : null}
      {p.reviews.some((r) => r.note) ? (
        <BoxBody>
          {p.reviews
            .filter((r) => r.note)
            .map((r) => (
              <p key={r.months}>
                <span className="font-semibold">{t("review.months", { months: r.months })}:</span>{" "}
                {r.note}
              </p>
            ))}
        </BoxBody>
      ) : null}
      {judged && used && p.can_change && left.length ? (
        <OpenRows>
          <OpenRow title={t("review.add")}>
            <ReviewForm {...on} months={[...left]} />
          </OpenRow>
        </OpenRows>
      ) : null}
    </TintBox>
  );
}

function Orders({
  t,
  p,
  on,
  today,
  may,
  open,
}: {
  t: T;
  p: PurchaseDetail;
  on: On;
  today: string;
  may: boolean;
  open: boolean;
}) {
  const chosen = p.quotes.find((q) => q.chosen);
  return (
    <TintBox
      id="orders"
      className="scroll-mt-24"
      heading="h2"
      tone="mauve"
      title={t("order.title")}
      count={p.orders.length || undefined}
    >
      {p.orders.length ? null : (
        <BoxBody>
          <p>{t("order.none")}</p>
        </BoxBody>
      )}
      {p.orders.length || may ? (
        <OpenRows>
          {p.orders.map((o) => (
            <ActionRow
              key={o.id}
              phoneFit
              title={o.supplier_name}
              meta={[
                t("order.meta", {
                  date: formatDate(o.ordered_on),
                  billed: formatPence(o.billed_pence),
                }),
                o.pay_on && !o.ended_how && t("order.payMeta", { date: formatDate(o.pay_on) }),
                o.ended_how && t(`order.words.${o.ended_how}`),
              ]
                .filter(Boolean)
                .join(" ")}
              word={formatPence(o.net_pence)}
            >
              {p.can_change && !o.ended_how ? (
                <EndOrderForm
                  orgSlug={on.orgSlug}
                  order={o.id}
                  supplier={o.supplier_name}
                  billed={o.billed_pence > 0}
                />
              ) : null}
            </ActionRow>
          ))}
          {may ? (
            <OpenRow title={t("order.add")} open={open}>
              {/* A new form for every order: the last one's words are not the next one's. */}
              <OrderForm
                key={p.orders.length}
                {...on}
                supplier={p.orders.length ? "" : (chosen?.supplier_name ?? "")}
                amount={p.orders.length ? null : (chosen?.net_pence ?? null)}
                today={today}
              />
            </OpenRow>
          ) : null}
        </OpenRows>
      ) : null}
    </TintBox>
  );
}

function History({ t, p }: { t: T; p: PurchaseDetail }) {
  return (
    <TintBox heading="h2" tone="mauve" title={t("history.title")} count={p.steps.length}>
      <OpenRows>
        {p.steps.map((s, i) => (
          <ActionRow
            key={i}
            phoneFit
            title={
              s.step === "review"
                ? t("history.review", { months: s.reason ?? "" })
                : t(`history.${s.step as "created"}`)
            }
            meta={
              <>
                {t("history.meta", {
                  name: s.by ?? t("history.somebody"),
                  date: formatDate(s.at),
                })}
                {s.reason && s.step !== "review" ? <span className="block">{s.reason}</span> : null}
              </>
            }
            word={s.amount_pence === null ? undefined : formatPence(s.amount_pence)}
          />
        ))}
      </OpenRows>
      {p.approved_alone ? (
        <BoxBody>
          <Alert tone="info">{t("history.alone")}</Alert>
        </BoxBody>
      ) : null}
    </TintBox>
  );
}
