import { redirect } from "next/navigation";
import { type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { exportNotRecorded, logExport } from "@/core/export-audit";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace } from "@/core/tenancy";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import {
  invoiceRows,
  paymentRows,
  periodSchema,
  type InvoiceFileRow,
  type PaymentFileRow,
} from "@/modules/events/invoices/csv";
import { toCsv } from "@/modules/reporting/report";

const INVOICE_COLUMNS = [
  "type",
  "number",
  "issued",
  "supply",
  "due",
  "client",
  "event",
  "eventOn",
  "reference",
  "rate",
  "net",
  "vat",
  "gross",
  "credits",
] as const;
const PAYMENT_COLUMNS = [
  "type",
  "date",
  "number",
  "client",
  "amount",
  "method",
  "reference",
  "reversed",
] as const;

/**
 * One property's invoices or payments for the accountant (events.invoices). Row level security
 * decides what can be read; the download is recorded, without its contents, before anything is sent.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  if (!ws.enabledModules.has("events") || !can(ws, "events.invoices"))
    return new Response(null, { status: 404 });
  const q = request.nextUrl.searchParams;
  const location = uuidSchema.safeParse(q.get("location"));
  const period = periodSchema.safeParse({ from: q.get("from"), to: q.get("to") });
  const file = q.get("file") === "payments" ? "payments" : "invoices";
  if (!location.success) return new Response(null, { status: 400 });
  // The form is an ordinary page form, so what went wrong is said on that page.
  const back = (problem: "period" | "failed") =>
    redirect(`/app/${ws.organisation.slug}/events/invoices?file=${problem}#files`);
  if (!period.success) return back("period");
  const { from, to } = period.data;
  const org = ws.organisation.id;
  const supabase = await createClient();
  const [t, tp] = await Promise.all([
    getTranslations("events.invoices.file"),
    getTranslations("events.invoices.payments"),
  ]);

  let rows: string[][];
  if (file === "invoices") {
    const { data, error } = await fetchAll<InvoiceFileRow>(
      (a, b) =>
        supabase
          .from("ev_invoices")
          .select("kind, number, issued_on, due_on, content")
          .eq("organisation_id", org)
          .eq("location_id", location.data)
          .gte("issued_on", from)
          .lte("issued_on", to)
          .order("seq")
          .range(a, b) as unknown as PromiseLike<{ data: InvoiceFileRow[] | null; error: null }>,
    );
    if (error || !data) return back("failed");
    rows = [
      INVOICE_COLUMNS.map((c) => t(`invoiceColumns.${c}`)),
      ...invoiceRows(data, {
        type: (kind) => t(kind === "credit" ? "credit" : "invoice"),
        noVat: t("noVat"),
      }),
    ];
  } else {
    type Row = Omit<PaymentFileRow, "number" | "client"> & {
      ev_invoices: { number: string; client: { name: string | null; company: string | null } };
    };
    const { data, error } = await fetchAll<Row>(
      (a, b) =>
        supabase
          .from("ev_invoice_payments")
          .select(
            "paid_on, refund, amount_pence, method, reference, reversed_at, ev_invoices!inner(number, location_id, client:content->client)",
          )
          .eq("organisation_id", org)
          .eq("ev_invoices.location_id", location.data)
          .gte("paid_on", from)
          .lte("paid_on", to)
          .order("paid_on")
          .order("id")
          .range(a, b) as unknown as PromiseLike<{ data: Row[] | null; error: null }>,
    );
    if (error || !data) return back("failed");
    rows = [
      PAYMENT_COLUMNS.map((c) => t(`paymentColumns.${c}`)),
      ...paymentRows(
        data.map(({ ev_invoices: i, ...p }) => ({
          ...p,
          number: i.number,
          client: i.client.company ?? i.client.name ?? "",
        })),
        {
          type: (refund, reversed) =>
            t(
              refund
                ? reversed
                  ? "refundReversed"
                  : "refund"
                : reversed
                  ? "paymentReversed"
                  : "payment",
            ),
          method: (m) => tp(`methods.${m}`),
        },
      ),
    ];
  }
  // The database refuses the record, and so the file, to anyone outside the events team there.
  const logged = await logExport(ws, "event_invoices", {
    locationId: location.data,
    from,
    to,
    format: "csv",
    rows: rows.length - 1,
  });
  if (!logged) return exportNotRecorded();
  return new Response(`\uFEFF${toCsv(rows)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="event-${file}-${from}-to-${to}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
