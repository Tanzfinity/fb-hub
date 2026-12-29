// The "Invoices" tab of a booking. People who run events see where each invoice stands; people with
// events.invoices also see amounts, open invoices and write them.
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { ActionRow } from "@/components/ui/open-row";
import { formatPence } from "@/core/money";
import { formatDate } from "@/core/time";
import type { BookingInvoice, loadInvoiceDrafts } from "../data";
import { BOOKING_KINDS, INVOICE_TONE } from "../types";

export async function InvoicesTab({
  events,
  eventId,
  invoices,
  drafts,
  failed,
  full,
}: {
  /** /app/{slug}/events */
  events: string;
  eventId: string;
  invoices: BookingInvoice[];
  drafts: Awaited<ReturnType<typeof loadInvoiceDrafts>>["drafts"];
  failed: boolean;
  full: boolean;
}) {
  const t = await getTranslations("events.invoices");
  const write = `${events}/${eventId}/invoices`;
  const finalStands = invoices.some((i) => i.kind === "final" && i.stands);
  const fresh = BOOKING_KINDS.filter((k) => !drafts.some((d) => d.kind === k));
  return (
    <>
      {failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}
      <ListRows
        tone="mauve"
        title={t("tab.title")}
        count={invoices.length || undefined}
        description={t(full ? "tab.aboutFull" : "tab.aboutStatus")}
      >
        {invoices.length ? (
          invoices.map((i) => (
            <ListRow
              key={i.invoice_id}
              // An invoice from the property the booking was at before opens only for people there.
              href={i.total_pence !== null ? `${events}/invoices/${i.invoice_id}` : undefined}
              fullTitle
              phoneFit
              title={t("numbered", { kind: t(`kinds.${i.kind}`), number: i.number })}
              meta={[
                i.total_pence !== null ? formatPence(i.total_pence) : null,
                t("issuedOn", { date: formatDate(i.issued_on) }),
                i.due_on ? t("dueOn", { date: formatDate(i.due_on) }) : null,
                i.balance_pence !== null && i.balance_pence > 0
                  ? t("owed", { amount: formatPence(i.balance_pence) })
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              status={{ label: t(`states.${i.state}`), tone: INVOICE_TONE[i.state] }}
            />
          ))
        ) : (
          <p className="text-muted-foreground px-5 py-4">{t("tab.none")}</p>
        )}
      </ListRows>
      {full && drafts.length ? (
        <ListRows tone="peach" title={t("tab.drafts")} count={drafts.length}>
          {drafts.map((d) => (
            <ListRow
              key={d.kind}
              href={`${write}/${d.kind}/check`}
              title={t(`kinds.${d.kind}`)}
              meta={t("tab.draftMeta", { date: formatDate(d.updatedAt) })}
              trailing={t("tab.continue")}
            />
          ))}
        </ListRows>
      ) : null}
      {full && finalStands ? <Alert live={false}>{t("tab.finalStands")}</Alert> : null}
      {full && !finalStands && fresh.length ? (
        <ListRows tone="cream" title={t("tab.newTitle")}>
          {fresh.map((k) => (
            <ActionRow key={k} title={t(`tab.write.${k}`)} meta={t(`tab.newMeta.${k}`)}>
              <Button asChild size="sm" variant="secondary">
                <Link href={`${write}/${k}`}>{t(`write.${k}`)}</Link>
              </Button>
            </ActionRow>
          ))}
        </ListRows>
      ) : null}
    </>
  );
}
