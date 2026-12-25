import { useTranslations } from "next-intl";
import { formatPence } from "@/core/money";
import { formatClock, formatDate, formatDateTime } from "@/core/time";
import { cn } from "@/lib/utils";
import type { EventType } from "../../constants";
import { netPence, rateText } from "../draft";
import type { DocumentContent } from "../types";

/**
 * A proposal or contract as it was sent. The one view of it: the manager's check, the organiser's
 * page and the printed copy all draw this, so nobody reads a different document.
 */
export function DocumentView({
  content: c,
  version,
  issuedAt,
  fingerprint,
  toSign = false,
}: {
  content: DocumentContent;
  /** Left out while it is a draft. */
  version?: number;
  issuedAt?: string;
  fingerprint?: string;
  /** Adds lines to sign on, to the printed copy only. */
  toSign?: boolean;
}) {
  const t = useTranslations("eventDocument.view");
  const te = useTranslations("events");
  const exVat = Boolean(c.vat?.show_ex_vat);
  const shown = (pence: number, bp: number | null) =>
    formatPence(exVat ? netPence(pence, bp) : pence);
  const sameDay = formatDate(c.event.starts_at) === formatDate(c.event.ends_at);
  const facts: [string, string | null][] = [
    [t("event"), c.event.title],
    [te("form.type"), te(`types.${c.event.type as EventType}`)],
    [
      te("issued.when"),
      sameDay
        ? te("issued.whenSameDay", {
            date: formatDate(c.event.starts_at),
            from: formatClock(c.event.starts_at),
            to: formatClock(c.event.ends_at),
          })
        : te("issued.whenRange", {
            from: formatDateTime(c.event.starts_at),
            to: formatDateTime(c.event.ends_at),
          }),
    ],
    [te("issued.where"), [c.event.room, c.event.venue].filter(Boolean).join(", ")],
    [t("guests"), String(c.guests)],
    [t("minimum"), c.minimum === null ? null : String(c.minimum)],
    [t("validUntil"), c.valid_until ? formatDate(c.valid_until) : null],
  ];
  const dues = [
    ...(c.deposit_pence
      ? [{ label: t("deposit"), due: c.deposit_due_on, amount: c.deposit_pence }]
      : []),
    ...c.payments.map((p) => ({ label: t("payment"), due: p.due_on, amount: p.amount_pence })),
  ];
  return (
    <article className="flex min-w-0 flex-col gap-6 break-words print:gap-4 print:text-[11pt]">
      <header className="flex flex-col gap-1">
        <h2 className="text-2xl font-semibold">{t(`title.${c.kind}`)}</h2>
        <p className="text-muted-foreground text-sm">
          {version && issuedAt
            ? t("version", { version, date: formatDate(issuedAt) })
            : t("notSentYet")}
        </p>
      </header>

      <div className="grid gap-5 sm:grid-cols-2 print:grid-cols-2">
        <section aria-label={t("from")} className="flex flex-col">
          <h3 className="text-muted-foreground text-sm">{t("from")}</h3>
          {c.seller ? (
            <>
              <p className="font-semibold">{c.seller.name}</p>
              <p className="whitespace-pre-line">{c.seller.address}</p>
              <p>{c.seller.phone}</p>
              {c.seller.email ? <p>{c.seller.email}</p> : null}
            </>
          ) : (
            <p>{t("missing")}</p>
          )}
        </section>
        <section aria-label={t("for")} className="flex flex-col">
          <h3 className="text-muted-foreground text-sm">{t("for")}</h3>
          <p className="font-semibold">{c.client.name ?? t("missing")}</p>
          {c.client.company ? <p>{c.client.company}</p> : null}
          {c.client.address ? <p className="whitespace-pre-line">{c.client.address}</p> : null}
        </section>
      </div>

      <dl className="grid gap-3 sm:grid-cols-2 print:grid-cols-2">
        {facts
          .filter(([, v]) => v)
          .map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-muted-foreground text-sm">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
      </dl>

      <section aria-labelledby="doc-lines" className="flex flex-col gap-2">
        <h3 id="doc-lines" className="border-border break-after-avoid border-b pb-1 font-semibold">
          {t("included")}
        </h3>
        {c.vat ? (
          <p className="text-muted-foreground text-sm">{t(exVat ? "pricesEx" : "pricesInc")}</p>
        ) : null}
        {c.lines.length ? (
          <ul className="divide-border divide-y">
            {c.lines.map((l, i) => (
              <li key={i} className="flex break-inside-avoid justify-between gap-4 py-2">
                <div className="min-w-0">
                  <p className="font-medium">{l.name}</p>
                  {l.note ? <p className="text-sm whitespace-pre-line">{l.note}</p> : null}
                  <p className="text-muted-foreground text-sm">
                    {t(l.per_person ? "perPerson" : "each", {
                      count: l.quantity,
                      price: shown(l.price_pence, l.vat_bp),
                    })}
                    {c.vat
                      ? `, ${l.vat_bp === null ? t("noVat") : t("vatAt", { rate: rateText(l.vat_bp) })}`
                      : ""}
                  </p>
                </div>
                <p className="shrink-0 font-medium tabular-nums">
                  {shown(l.total_pence, l.vat_bp)}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">{t("noLines")}</p>
        )}
        <dl className="border-border flex break-inside-avoid flex-col gap-1 border-t pt-2">
          {c.vat ? (
            <>
              <Sum label={t("net")} pence={c.vat.net_pence} />
              {c.vat.rates
                .filter((r) => r.vat_bp)
                .map((r) => (
                  <Sum
                    key={r.vat_bp}
                    label={t("vat", { rate: rateText(r.vat_bp ?? 0) })}
                    pence={r.vat_pence}
                  />
                ))}
            </>
          ) : null}
          <Sum label={t(c.vat ? "totalInc" : "total")} pence={c.total_pence} strong />
        </dl>
        {c.vat ? <p className="text-muted-foreground text-sm">{t("vatNote")}</p> : null}
      </section>

      {dues.length ? (
        <section aria-labelledby="doc-pay" className="flex break-inside-avoid flex-col gap-2">
          <h3 id="doc-pay" className="border-border break-after-avoid border-b pb-1 font-semibold">
            {t("payments")}
          </h3>
          <dl className="flex flex-col gap-1">
            {dues.map((d, i) => (
              <Sum
                key={i}
                label={d.due ? t("dueBy", { what: d.label, date: formatDate(d.due) }) : d.label}
                pence={d.amount}
              />
            ))}
            {c.balance_pence > 0 ? <Sum label={t("balance")} pence={c.balance_pence} /> : null}
          </dl>
        </section>
      ) : null}

      {c.notes ? (
        <section aria-labelledby="doc-notes" className="flex flex-col gap-1">
          <h3
            id="doc-notes"
            className="border-border break-after-avoid border-b pb-1 font-semibold"
          >
            {t("notes")}
          </h3>
          <p className="whitespace-pre-line">{c.notes}</p>
        </section>
      ) : null}

      {c.terms ? (
        <section aria-labelledby="doc-terms" className="flex flex-col gap-4">
          <h3
            id="doc-terms"
            className="border-border break-after-avoid border-b pb-1 font-semibold"
          >
            {t("terms", { version: c.terms.version })}
          </h3>
          {c.terms.sections.map((s, i) => (
            <div key={i}>
              <h4 className="break-after-avoid font-semibold">{s.heading}</h4>
              <p className="whitespace-pre-line">{s.text}</p>
            </div>
          ))}
        </section>
      ) : null}

      {c.seller?.privacy_url ? (
        <p className="text-sm">
          {t("privacy")}{" "}
          <a
            href={c.seller.privacy_url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent-text break-all underline underline-offset-4"
          >
            {c.seller.privacy_url}
            <span className="sr-only"> ({t("newTab")})</span>
          </a>
        </p>
      ) : null}
      {fingerprint ? (
        <p className="text-muted-foreground text-sm break-all">
          {t("fingerprint", { code: fingerprint.slice(0, 16) })}
        </p>
      ) : null}
      {toSign ? (
        <div className="mt-10 hidden break-inside-avoid grid-cols-2 gap-10 print:grid">
          <p className="border-foreground border-t pt-1">{t("signLine")}</p>
          <p className="border-foreground border-t pt-1">{t("signDate")}</p>
        </div>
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
