import { getTranslations } from "next-intl/server";
import { CreditCard } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { formatPence } from "@/core/money";
import { formatDateTime } from "@/core/time";
import { failureWord, paymentView, type SpaPayment } from "../payments";
import { MoneyForm } from "./money-form";

const TONE = { waiting: "warning", paid: "success", saved: "success", failed: "danger" } as const;

/** The card behind an online booking: what was agreed, paid, charged and given back. */
export async function BookingPayment({
  orgSlug,
  booking: b,
  payments,
  visitStarted,
  canCharge,
}: {
  orgSlug: string;
  booking: { id: string; status: string; guest_name: string | null; total_pence: number };
  payments: SpaPayment[];
  visitStarted: boolean;
  canCharge: boolean;
}) {
  const t = await getTranslations("spa.payments");
  const view = paymentView(payments, b.status, visitStarted);
  const a = view.agreed;
  if (!a) return null;
  const card = a.card_last4
    ? t("card", {
        brand: (a.card_brand ?? "").replace(/^./, (c) => c.toUpperCase()),
        last4: a.card_last4,
      })
    : t("cardGone");
  const rest = b.total_pence - a.amount_pence;
  const form = { orgSlug, bookingId: b.id, guest: b.guest_name ?? t("theGuest"), card };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CreditCard className="text-accent-text size-5" aria-hidden />
          {t("title")}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-1 text-sm">
          <p className="text-base font-semibold">
            {a.kind === "guarantee"
              ? t(
                  view.moves.some((m) => m.kind === "fee" && m.state === "paid") ? "used" : "saved",
                  {
                    card,
                  },
                )
              : t("paid", { price: formatPence(a.amount_pence), card })}
          </p>
          {a.kind === "deposit" && rest > 0 && !["cancelled", "no_show"].includes(b.status) ? (
            <p>{t("balance", { price: formatPence(rest) })}</p>
          ) : null}
          {b.status === "requested" && a.amount_pence > 0 ? <p>{t("declineRefunds")}</p> : null}
          {a.released_at && a.kind === "guarantee" ? <p>{t("released")}</p> : null}
        </div>
        <div className="text-sm">
          <h3 className="font-semibold">{t("agreedTitle")}</h3>
          <p className="break-words">{a.terms_text}</p>
          {a.agreed_at ? (
            <p className="text-muted-foreground">
              {t("agreedAt", { when: formatDateTime(a.agreed_at) })}
            </p>
          ) : null}
        </div>
        {view.moves.length ? (
          <ul className="flex flex-col gap-3 text-sm" aria-label={t("history")}>
            {view.moves.map((m) => (
              <li key={m.id} className="flex flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">
                    {t(`kinds.${m.kind as "fee" | "refund"}`, {
                      price: formatPence(m.amount_pence),
                    })}
                  </span>
                  <Badge tone={TONE[m.state]}>
                    {t(`states.${m.state as "waiting" | "paid" | "failed"}`)}
                  </Badge>
                </span>
                {m.state === "failed" ? (
                  <span>{t(`failures.${failureWord(m.failure_code)}` as never)}</span>
                ) : null}
                <span className="text-muted-foreground break-words">
                  {[formatDateTime(m.created_at), m.reason].filter(Boolean).join(", ")}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {canCharge && view.feePence > 0 ? (
          <MoneyForm {...form} kind="fee" maxPence={view.feePence} />
        ) : null}
        {canCharge && view.refundPence > 0 ? (
          <MoneyForm {...form} kind="refund" maxPence={view.refundPence} />
        ) : null}
      </CardContent>
    </Card>
  );
}
