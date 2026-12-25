import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { EventsTabs } from "@/components/app-shell/section-tabs";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { can } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import { EventsLimitPage } from "@/modules/events/components/events-limit";
import { loadSeller } from "@/modules/events/documents/data";
import { InvoiceSettingsForm } from "@/modules/events/invoices/components/settings-form";
import { loadInvoiceSettings } from "@/modules/events/invoices/data";
import { invoicesProperty } from "@/modules/events/invoices/invoice-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("events.invoices.settings");
  return { title: t("title") };
}

/** Who a property's invoices are from, how to pay them, and its own number series. */
export default async function InvoiceSettingsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/events/settings/invoices">) {
  const p = await invoicesProperty((await params).orgSlug, (await searchParams).at);
  const [t, ti, te] = await Promise.all([
    getTranslations("events.invoices.settings"),
    getTranslations("events.invoices"),
    getTranslations("events"),
  ]);
  const back = can(p.ws, "events.manage")
    ? { href: `${p.base}/settings`, label: te("settings.title") }
    : { href: `${p.base}/invoices`, label: ti("title") };
  if (p.limited) return <EventsLimitPage title={t("title")} back={back.href} failed={p.failed} />;
  const org = p.ws.organisation.id;
  const supabase = await createClient();
  const [own, seller] = p.current
    ? await Promise.all([
        loadInvoiceSettings(supabase, org, p.current.id),
        loadSeller(supabase, org, p.current.id),
      ])
    : [null, null];
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={p.current ? t("description", { property: p.current.name }) : undefined}
        back={back}
      />
      <EventsTabs ws={p.ws} />
      {!p.current || !own ? (
        <EmptyState title={te("chooseProperty")} />
      ) : own.failed ? (
        <Alert tone="danger">{te("loadError")}</Alert>
      ) : (
        <InvoiceSettingsForm
          key={p.current.id}
          orgSlug={p.ws.organisation.slug}
          locationId={p.current.id}
          settings={own.settings}
          numbered={own.numbered}
          suggested={seller?.seller ?? null}
        />
      )}
    </div>
  );
}
