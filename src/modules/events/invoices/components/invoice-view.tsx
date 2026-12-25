import { useTranslations } from "next-intl";
import { formatPence } from "@/core/money";
import { formatDate } from "@/core/time";
import { cn } from "@/lib/utils";
import { netPence, rateText } from "../../documents/draft";
import type { InvoiceContent } from "../types";

/**
 * An invoice or credit note as it was issued. The one drawing of it: the check before it is issued,
 * the page and the printed copy. A VAT registered business shows each line without VAT, its rate,
 * and the VAT for each rate; one that is not registered never mentions VAT.
 */
export function InvoiceView({ content: c }: { content: InvoiceContent }) {
  const t = useTranslations("events.invoices.view");
  const vat = Boolean(c.vat);
  const credit = c.kind === "credit";
  const facts: [string, string | null][] = [
    [t("number"), c.number ?? t("draft")],
    [t("issued"), formatDate(c.issued_on)],
    [t("supply"), vat ? formatDate(c.supply_on) : null],
    [t("due"), c.due_on ? formatDate(c.due_on) : null],
    [
      t("corrects"),
      c.credits
        ? t("correctsValue", { number: c.credits.number, date: formatDate(c.credits.issued_on) })
        : null,
    ],
    [
      t("event"),
      t("eventValue", {
        title: c.event.title,
        date: formatDate(c.event.starts_at),
        venue: c.event.venue,
      }),
    ],
    [t("reference"), c.reference],
    [t("reason"), credit ? c.notes : null],
  ];
  const rateWord = (bp: number | null) => (bp === null ? t("noVat") : rateText(bp));
  const head =
    "text-muted-foreground px-2 py-2 text-right text-sm font-medium first:pl-0 last:pr-0";
  const cell = "px-2 py-2 text-right align-top tabular-nums first:pl-0 last:pr-0";
  const bank = c.payment?.bank;
  return (
    <article className="flex min-w-0 flex-col gap-6 break-words print:gap-4 print:text-[10.5pt]">
      {c.demo ? (
        <p className="border-warning text-warning border-2 px-3 py-2 text-center font-bold">
          {t("demo")}
        </p>
      ) : null}
      <header>
        <h2 className="text-2xl font-semibold">
          {t(credit ? "credit" : vat ? "vatInvoice" : "invoice")}
        </h2>
        {c.kind === "deposit" || c.kind === "interim" ? (
          <p className="text-muted-foreground">{t(`part.${c.kind}`)}</p>
        ) : null}
      </header>

      <div className="grid gap-5 sm:grid-cols-2 print:grid-cols-2">
        <section aria-label={t("from")} className="flex min-w-0 flex-col">
          <h3 className="text-muted-foreground text-sm">{t("from")}</h3>
          {c.seller ? (
            <>
              <p className="font-semibold">{c.seller.name}</p>
              <p className="whitespace-pre-line">{c.seller.address}</p>
              <p>{c.seller.phone}</p>
              {c.seller.email ? <p>{c.seller.email}</p> : null}
              {c.seller.company_number ? (
                <p>{t("companyNumber", { number: c.seller.company_number })}</p>
              ) : null}
              {c.seller.vat_number ? (
                <p>{t("vatNumber", { number: c.seller.vat_number })}</p>
              ) : null}
            </>
          ) : (
            <p>{t("missing")}</p>
          )}
        </section>
        <section aria-label={t("to")} className="flex min-w-0 flex-col">
          <h3 className="text-muted-foreground text-sm">{t("to")}</h3>
          <p className="font-semibold">{c.client.company ?? c.client.name ?? t("missing")}</p>
          {c.client.company && c.client.name ? <p>{c.client.name}</p> : null}
          <p className="whitespace-pre-line">{c.client.address ?? t("missing")}</p>
        </section>
      </div>

      <dl className="grid gap-3 sm:grid-cols-2 print:grid-cols-2">
        {facts
          .filter(([, v]) => v)
          .map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-muted-foreground text-sm">{label}</dt>
              <dd className="font-medium whitespace-pre-line">{value}</dd>
            </div>
          ))}
      </dl>

      <section aria-labelledby="inv-lines" className="flex flex-col gap-2">
        <h3 id="inv-lines" className="break-after-avoid font-semibold">
          {t("lines")}
        </h3>
        {c.lines.length ? (
          <>
            {/* Phones: one block per line. From small screens up, and on paper: the table. */}
            <ul className="divide-border border-border divide-y border-y sm:hidden print:hidden">
              {c.lines.map((l, i) => (
                <li key={i} className="flex justify-between gap-4 py-2">
                  <div className="min-w-0">
                    <p className="font-medium">{l.name}</p>
                    {l.note ? <p className="text-sm">{l.note}</p> : null}
                    <p className="text-muted-foreground text-sm">
                      {l.quantity} ×{" "}
                      {formatPence(vat ? netPence(l.price_pence, l.vat_bp) : l.price_pence)}
                      {vat ? `, ${t("rate")}: ${rateWord(l.vat_bp)}` : ""}
                    </p>
                  </div>
                  <p className="shrink-0 font-medium tabular-nums">
                    {formatPence(vat ? netPence(l.total_pence, l.vat_bp) : l.total_pence)}
                  </p>
                </li>
              ))}
              {vat ? <li className="text-muted-foreground py-2 text-sm">{t("amountEx")}</li> : null}
            </ul>
            <table className="border-border hidden w-full border-y sm:table print:table">
              <thead>
                <tr className="border-border border-b">
                  <th scope="col" className={cn(head, "text-left")}>
                    {t("description")}
                  </th>
                  <th scope="col" className={head}>
                    {t("quantity")}
                  </th>
                  <th scope="col" className={head}>
                    {t(vat ? "unitEx" : "unit")}
                  </th>
                  {vat ? (
                    <th scope="col" className={head}>
                      {t("rate")}
                    </th>
                  ) : null}
                  <th scope="col" className={head}>
                    {t(vat ? "amountEx" : "amount")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {c.lines.map((l, i) => (
                  <tr key={i} className="break-inside-avoid">
                    <td className={cn(cell, "text-left")}>
                      <p className="font-medium">{l.name}</p>
                      {l.note ? <p className="text-sm">{l.note}</p> : null}
                    </td>
                    <td className={cell}>{l.quantity}</td>
                    <td className={cell}>
                      {formatPence(vat ? netPence(l.price_pence, l.vat_bp) : l.price_pence)}
                    </td>
                    {vat ? <td className={cell}>{rateWord(l.vat_bp)}</td> : null}
                    <td className={cell}>
                      {formatPence(vat ? netPence(l.total_pence, l.vat_bp) : l.total_pence)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <p className="text-muted-foreground">{t("noLines")}</p>
        )}
        {c.taken_off.length ? (
          <dl className="flex break-inside-avoid flex-col gap-1">
            <Sum label={t(vat ? "linesTotalInc" : "linesTotal")} pence={c.lines_total_pence} />
            {c.taken_off.map((x) => (
              <Sum
                key={x.id}
                label={`${t("less", {
                  kind: t(`lessKind.${x.kind as "deposit" | "interim"}`),
                  number: x.number,
                  date: formatDate(x.issued_on),
                })}${vat ? `, ${t("lessVat", { vat: formatPence(x.vat_pence) })}` : ""}`}
                pence={-x.gross_pence}
              />
            ))}
          </dl>
        ) : null}
      </section>

      <section className="flex break-inside-avoid flex-col gap-2">
        {c.vat ? (
          <>
            <h3 className="font-semibold">{t("summary")}</h3>
            <table className="border-border w-full border-y">
              <thead>
                <tr className="border-border border-b">
                  <th scope="col" className={cn(head, "text-left")}>
                    {t("rate")}
                  </th>
                  {(["net", "vat", "gross"] as const).map((k) => (
                    <th key={k} scope="col" className={head}>
                      {t(k)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {c.rates.map((r) => (
                  <tr key={r.vat_bp ?? "none"}>
                    <th scope="row" className={cn(cell, "text-left font-normal")}>
                      {rateWord(r.vat_bp)}
                    </th>
                    <td className={cell}>{formatPence(r.net_pence)}</td>
                    <td className={cell}>{formatPence(r.vat_pence)}</td>
                    <td className={cell}>{formatPence(r.gross_pence)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : null}
        <dl className="flex flex-col gap-1">
          {c.vat ? (
            <>
              <Sum label={t("totalNet")} pence={c.vat.net_pence} />
              <Sum label={t("totalVat")} pence={c.vat.vat_pence} />
            </>
          ) : null}
          <Sum label={t(credit ? "total.credit" : "total.invoice")} pence={c.total_pence} strong />
        </dl>
        {c.vat ? <p className="text-muted-foreground text-sm">{t("vatNote")}</p> : null}
      </section>

      {bank || c.payment?.note ? (
        <section aria-labelledby="inv-pay" className="flex break-inside-avoid flex-col gap-2">
          <h3 id="inv-pay" className="border-border border-b pb-1 font-semibold">
            {t("paying")}
          </h3>
          {bank ? (
            <dl className="grid gap-3 sm:grid-cols-4 print:grid-cols-4">
              {(
                [
                  [t("accountName"), bank.name],
                  [t("sortCode"), bank.sort_code],
                  [t("accountNumber"), bank.account_number],
                  [t("payRef"), c.number ?? null],
                ] as const
              ).map(([label, value]) =>
                value ? (
                  <div key={label} className="min-w-0">
                    <dt className="text-muted-foreground text-sm">{label}</dt>
                    <dd className="font-medium tabular-nums">{value}</dd>
                  </div>
                ) : null,
              )}
            </dl>
          ) : null}
          {c.payment?.note ? <p className="whitespace-pre-line">{c.payment.note}</p> : null}
        </section>
      ) : null}

      {c.notes && !credit ? (
        <section aria-labelledby="inv-notes" className="flex flex-col gap-1">
          <h3
            id="inv-notes"
            className="border-border break-after-avoid border-b pb-1 font-semibold"
          >
            {t("notes")}
          </h3>
          <p className="whitespace-pre-line">{c.notes}</p>
        </section>
      ) : null}
    </article>
  );
}

function Sum({ label, pence, strong }: { label: string; pence: number; strong?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-4", strong && "text-lg font-bold")}>
      <dt className="min-w-0">{label}</dt>
      <dd className="shrink-0 tabular-nums">{formatPence(pence)}</dd>
    </div>
  );
}
