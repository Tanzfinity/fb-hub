import "server-only";
import { getTranslations } from "next-intl/server";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/data-table";
import { Badge } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRow } from "@/components/ui/list-row";
import { ActionRow, BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { ShowMoreRows } from "@/components/ui/show-more";
import { TableScroll } from "@/components/ui/table-scroll";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { formatDate, formatDateTime } from "@/core/time";
import { cn } from "@/lib/utils";
import type { BillToApprove, OpenBill } from "../bill-load";
import { AnswerForm, ApproveForm, SendBackForm } from "./bill-approval-forms";

type T = Awaited<ReturnType<typeof getTranslations<"finance.bills.approve">>>;
type Waits = Pick<BillToApprove, "approval" | "why" | "waits_for">;

/** What this person can do about it, and who can when they can't. */
function wordsOf(t: T, b: Waits): { title: string; note: string | null } {
  const names = b.waits_for ?? [];
  const others = names.length
    ? t("waitsFor", { names: names.join(", "), n: names.length })
    : t("waitsForNobody");
  switch (b.why) {
    case "yes":
      return { title: t("you"), note: null };
    case "alone":
      return { title: t("you"), note: t("aloneNote") };
    case "photo":
      return { title: t("noPhoto"), note: null };
    case "over":
      return { title: t("over"), note: others };
    case "author":
      return { title: t("author"), note: others };
    default:
      return { title: others, note: null };
  }
}
const pounds = (b: Pick<BillToApprove, "is_credit" | "pence">) =>
  formatPence(b.is_credit ? -b.pence : b.pence);
const sumOf = (rows: BillToApprove[]) =>
  rows.reduce((n, b) => n + (b.is_credit ? -b.pence : b.pence), 0);

/** The figure at the top of the page of bills. */
export async function toApproveFigure(bills: BillToApprove[]) {
  const t = await getTranslations("finance.bills.approve");
  return {
    key: "approve",
    label: t("title"),
    value: formatPence(sumOf(bills)),
    note: t("bills", { n: bills.length }),
  };
}

/** Every bill that waits for approval, the first due first (drawing 2). */
export async function ToApprove({
  bills,
  name,
  href,
}: {
  bills: BillToApprove[];
  /** The property's name; null when there is only one. */
  name: ((id: string | null) => string) | null;
  href: (id: string) => string;
}) {
  const t = await getTranslations("finance.bills.approve");
  if (!bills.length)
    return (
      <TintBox heading="h2" tone="peach" title={t("title")}>
        <BoxBody>
          <p>{t("none")}</p>
        </BoxBody>
      </TintBox>
    );
  const about = (b: BillToApprove) =>
    [
      b.reference
        ? t(b.is_credit ? "creditNumber" : "billNumber", { reference: b.reference })
        : b.is_credit && t("credit"),
      b.due_date
        ? t("due", { day: formatDate(b.due_date) })
        : t("dated", { day: formatDate(b.bill_date) }),
      name?.(b.location_id),
    ]
      .filter(Boolean)
      .join(", ");
  const check = (b: BillToApprove) =>
    !b.checked ? (
      t("noDelivery")
    ) : b.differences ? (
      <Badge tone="warning">{t("differences", { n: b.differences })}</Badge>
    ) : (
      <Badge tone="success">{t("agrees")}</Badge>
    );
  const approval = (b: BillToApprove) =>
    b.approval === "sent_back"
      ? { title: t("asked"), note: b.mine ? t("askedYou") : null }
      : wordsOf(t, b);
  return (
    <TintBox heading="h2" tone="peach" title={t("title")} count={t("soonest")}>
      <div className="border-border border-t px-2 pb-2 max-md:hidden">
        <TableScroll label={t("title")}>
          <Table>
            <TableHeader>
              <tr>
                <TableHead>{t("col.supplier")}</TableHead>
                <TableHead>{t("col.check")}</TableHead>
                <TableHead>{t("col.approval")}</TableHead>
                <TableHead className="text-right">{t("col.toPay")}</TableHead>
              </tr>
            </TableHeader>
            <ShowMoreRows as="tbody" columns={4} step={10}>
              {bills.map((b) => {
                const a = approval(b);
                return (
                  <TableRow key={b.id}>
                    <TableCell>
                      <Link href={href(b.id)} className="font-bold hover:underline">
                        {b.supplier_name}
                      </Link>
                      <span className="text-muted-foreground block text-sm">{about(b)}</span>
                    </TableCell>
                    <TableCell>{check(b)}</TableCell>
                    <TableCell>
                      {a.title}
                      {a.note ? (
                        <span className="text-muted-foreground block text-sm">{a.note}</span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right font-bold whitespace-nowrap tabular-nums">
                      {pounds(b)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </ShowMoreRows>
            <tfoot>
              <TableRow className="bg-tint">
                <TableCell colSpan={3} className="font-bold">
                  {t("bills", { n: bills.length })}
                </TableCell>
                <TableCell className="text-right font-bold whitespace-nowrap tabular-nums">
                  {formatPence(sumOf(bills))}
                </TableCell>
              </TableRow>
            </tfoot>
          </Table>
        </TableScroll>
      </div>
      <ShowMoreRows
        as="ul"
        aria-label={t("title")}
        step={5}
        className="divide-border border-border divide-y overflow-hidden rounded-b-[13px] border-t md:hidden"
      >
        {bills.map((b) => (
          <li key={b.id}>
            <ListRow
              href={href(b.id)}
              title={b.supplier_name}
              fullTitle
              meta={[about(b), approval(b).title].join(". ")}
              trailing={
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className="font-bold tabular-nums">{pounds(b)}</span>
                  {b.checked ? check(b) : null}
                </span>
              }
            />
          </li>
        ))}
      </ShowMoreRows>
    </TintBox>
  );
}

/** On a phone: the amount first, and the way to the photo (drawing 1). */
export async function PhoneAmount({ bill: b }: { bill: OpenBill }) {
  const t = await getTranslations("finance.bills.approve");
  return (
    <TintBox
      className="lg:hidden"
      heading="h2"
      tone="peach"
      title={t("col.toPay")}
      count={b.due_date ? t("dueOn", { day: formatDate(b.due_date) }) : undefined}
    >
      <p className="border-border border-t px-5 py-4 text-[2rem] leading-tight font-bold tabular-nums">
        {pounds({ is_credit: b.is_credit, pence: b.net_pence + b.vat_pence })}
      </p>
      {b.pages.length ? (
        <a
          href="#bill-photo"
          className="border-border text-accent-text flex min-h-12 items-center border-t px-5 font-bold underline-offset-4 hover:underline"
        >
          {t("seePhoto", { n: b.pages.length })}
        </a>
      ) : null}
    </TintBox>
  );
}

/** Whether it is approved, what this person can do about it, and what happened so far. */
export async function BillApproval({
  bill: b,
  orgSlug,
  mayAnswer,
  approves,
}: {
  bill: OpenBill;
  orgSlug: string;
  /** Somebody who may change the bill answers a question about it. */
  mayAnswer: boolean;
  /** Somebody with the permission to approve bills. */
  approves: boolean;
}) {
  if (b.approval === "not_needed" || b.voided_at) return null;
  const t = await getTranslations("finance.bills.approve");
  const at = { orgSlug, bill: b.id, seen: b.seen };
  const waiting = b.approval === "waiting";
  const canApprove = approves && waiting && (b.why === "yes" || b.why === "alone");
  const back =
    approves &&
    !["cant", "author", "alone"].includes(b.why) &&
    (waiting || (b.approval === "approved" && !b.paid_pence));
  const last = b.steps.findLast(
    (s) => s.step === (b.approval === "approved" ? "approved" : "sent_back"),
  );
  const words = wordsOf(t, b as Waits);
  const day =
    b.together > 1 && t("together", { n: b.together, amount: formatPence(b.together_pence) });
  const hasLimit = approves && b.why !== "cant";
  return (
    <TintBox heading="h2" tone="mauve" title={t(waiting && hasLimit ? "yourLimit" : "approval")}>
      <OpenRows>
        {b.approval === "approved" ? (
          <ActionRow
            phoneFit
            title={last?.by ? t("approvedBy", { name: last.by }) : t("approved")}
            meta={[last && formatDateTime(last.at), last?.note].filter(Boolean).join(". ")}
            word={
              <Badge tone={b.approved_alone ? "warning" : "success"}>
                {t(b.approved_alone ? "approvedAlone" : "approved")}
              </Badge>
            }
          />
        ) : b.approval === "sent_back" ? (
          <ActionRow
            phoneFit
            title={last?.note}
            meta={last && [last.by, formatDateTime(last.at)].filter(Boolean).join(", ")}
            word={<Badge tone="warning">{t("asked")}</Badge>}
          />
        ) : (
          <ActionRow
            phoneFit
            title={
              hasLimit
                ? b.limit_pence === null
                  ? t("anyAmount")
                  : t("upTo", { amount: formatPence(b.limit_pence) })
                : words.title
            }
            meta={[hasLimit && (canApprove && b.why === "yes" ? t("inside") : words.note), day]
              .filter((part): part is string => !!part)
              .map((part) => part.replace(/\.$/, ""))
              .join(". ")}
            word={
              hasLimit ? (
                <Badge tone={canApprove ? "success" : "warning"}>{words.title}</Badge>
              ) : (
                <Badge tone="warning">{t("notYet")}</Badge>
              )
            }
          />
        )}
        {canApprove || back ? (
          <div
            className={cn(
              "flex flex-col gap-3 px-5 py-4",
              waiting && "lg:[&:not(:has([open],[role=alert]))]:hidden",
            )}
          >
            {canApprove ? (
              <ApproveForm
                {...at}
                label={t("approve", {
                  amount: pounds({ is_credit: b.is_credit, pence: b.net_pence + b.vat_pence }),
                })}
              />
            ) : null}
            {back ? <SendBackForm {...at} inHead={waiting} /> : null}
          </div>
        ) : null}
        {b.approval === "sent_back" && mayAnswer ? (
          <div className="px-5 py-4">
            <AnswerForm {...at} />
          </div>
        ) : null}
        <OpenRow phoneFit title={t("steps")}>
          <ol className="flex flex-col gap-3">
            {b.steps.map((s, i) => (
              <li key={i}>
                <p className="font-semibold">
                  {t(`step.${s.step}`, { amount: formatPence(b.is_credit ? -s.pence : s.pence) })}
                </p>
                <p className="text-muted-foreground text-sm">
                  {[s.by, formatDateTime(s.at)].filter(Boolean).join(", ")}
                </p>
                {s.note ? <p>{s.note}</p> : null}
              </li>
            ))}
          </ol>
        </OpenRow>
      </OpenRows>
    </TintBox>
  );
}
