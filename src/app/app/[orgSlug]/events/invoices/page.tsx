import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { WordFilter } from "../../_hubs/word-filter";
import { PageHeader } from "@/components/app-shell/page-header";
import { EventsTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { addDays, formatDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { EventsLimitPage } from "@/modules/events/components/events-limit";
import {
  loadInvoiceList,
  loadInvoiceSettings,
  type ListedInvoice,
} from "@/modules/events/invoices/data";
import { invoicesProperty } from "@/modules/events/invoices/invoice-page";
import { INVOICE_TONE, type InvoiceState } from "@/modules/events/invoices/types";

const VIEWS = {
  open: ["overdue", "due_soon", "not_due"],
  overdue: ["overdue"],
  due_soon: ["due_soon"],
  not_due: ["not_due"],
  refund: ["refund"],
  paid: ["paid"],
  all: null,
} satisfies Record<string, InvoiceState[] | null>;
type View = keyof typeof VIEWS;
/** Paid ones are for looking back: the newest are enough here, and the files hold them all. */
const LATEST = 200;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("events.invoices");
  return { title: t("title") };
}

/** Who still owes what at the open property, and the accountant's files. */
export default async function InvoicesPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/events/invoices">) {
  const [{ orgSlug }, query] = await Promise.all([params, searchParams]);
  const p = await invoicesProperty(orgSlug, undefined);
  const [t, te] = await Promise.all([
    getTranslations("events.invoices"),
    getTranslations("events"),
  ]);
  if (p.limited) return <EventsLimitPage title={t("title")} back={p.base} failed={p.failed} />;
  if (!p.current)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} />
        <EventsTabs ws={p.ws} />
        <Alert tone="info">{te("chooseProperty")}</Alert>
      </div>
    );
  const org = p.ws.organisation.id;
  const supabase = await createClient();
  const [list, settings] = await Promise.all([
    loadInvoiceList(supabase, org, p.current.id),
    loadInvoiceSettings(supabase, org, p.current.id),
  ]);
  const asked = String(query.view);
  const view: View = Object.hasOwn(VIEWS, asked) ? (asked as View) : "open";
  const inView = (v: View) => {
    const states: readonly InvoiceState[] | null = VIEWS[v];
    return states ? list.invoices.filter((i) => states.includes(i.state)) : list.invoices;
  };
  const rows = inView(view);
  // What is still to come in: the oldest day to pay by first.
  if (view !== "all" && view !== "paid")
    rows.sort((a, b) => (a.due_on ?? "").localeCompare(b.due_on ?? "") || a.seq - b.seq);
  const sum = rows.reduce((s, i) => s + i.balance_pence, 0);
  const today = londonToday();
  const monthStart = `${today.slice(0, 7)}-01`;
  const lastMonth = `${addDays(monthStart, -1).slice(0, 7)}-01`;
  const views = (Object.keys(VIEWS) as View[]).filter(
    (v) => v !== "refund" || view === v || inView(v).length,
  );
  const meta = (i: ListedInvoice) =>
    [
      formatPence(i.total_pence),
      t("listMeta", { event: i.event_title, date: formatDate(i.event_on) }),
      i.due_on ? t("dueOn", { date: formatDate(i.due_on) }) : null,
      i.balance_pence > 0 && i.balance_pence !== i.total_pence
        ? t("owed", { amount: formatPence(i.balance_pence) })
        : i.balance_pence < 0
          ? t("toRefund", { amount: formatPence(-i.balance_pence) })
          : null,
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description", { property: p.current.name })}
        actions={
          <Button asChild variant="secondary">
            <Link href={`${p.base}/settings/invoices`}>{t("setUp")}</Link>
          </Button>
        }
      />
      <EventsTabs ws={p.ws} />
      {list.failed || settings.failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}
      {!settings.failed && !settings.settings ? (
        <Alert live={false}>{t("setUpFirst")}</Alert>
      ) : null}
      <WordFilter
        label={t("views.label")}
        options={views.map((v) => ({
          href: `${p.base}/invoices${v === "open" ? "" : `?view=${v}`}`,
          label: t(`views.${v}`),
          active: v === view,
        }))}
      />
      {list.failed ? null : rows.length ? (
        <ListRows
          tone="peach"
          title={t(`views.${view}`)}
          count={rows.length}
          description={
            view === "paid" || view === "all"
              ? undefined
              : t(sum < 0 ? "listRefund" : "listTotal", { amount: formatPence(Math.abs(sum)) })
          }
        >
          {rows.slice(0, LATEST).map((i) => (
            <ListRow
              key={i.invoice_id}
              href={`${p.base}/invoices/${i.invoice_id}`}
              fullTitle
              title={`${i.number} · ${i.client}`}
              meta={meta(i)}
              status={{ label: t(`states.${i.state}`), tone: INVOICE_TONE[i.state] }}
            />
          ))}
        </ListRows>
      ) : (
        <EmptyState title={t(`empty.${view}`)} />
      )}
      {rows.length > LATEST ? (
        <p className="text-muted-foreground text-sm">{t("latest", { count: LATEST })}</p>
      ) : null}

      {list.invoices.length ? (
        <TintBox
          heading="h2"
          tone="cream"
          title={t("file.title")}
          description={t("file.description")}
        >
          <BoxBody>
            {query.file === "period" || query.file === "failed" ? (
              <Alert tone="danger">{t(`file.problems.${query.file}`)}</Alert>
            ) : null}
            <form
              id="files"
              method="get"
              action={`${p.base}/invoices/export`}
              className="flex flex-col gap-4"
            >
              <input type="hidden" name="location" value={p.current.id} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="inv-file-from" label={t("file.from")}>
                  <Input name="from" type="date" required defaultValue={lastMonth} />
                </Field>
                <Field id="inv-file-to" label={t("file.to")}>
                  <Input name="to" type="date" required defaultValue={today} />
                </Field>
              </div>
              <p className="text-muted-foreground text-sm">{t("file.hint")}</p>
              <div className="flex flex-wrap gap-3">
                <Button type="submit" name="file" value="invoices" variant="secondary">
                  {t("file.invoices")}
                </Button>
                <Button type="submit" name="file" value="payments" variant="secondary">
                  {t("file.payments")}
                </Button>
              </div>
            </form>
          </BoxBody>
        </TintBox>
      ) : null}
    </div>
  );
}
