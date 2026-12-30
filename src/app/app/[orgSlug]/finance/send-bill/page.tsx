import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { EmptyState } from "@/components/ui/feedback";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { loadSendBill } from "@/modules/finance/bill-load";
import { KeptBills, SendBillForm } from "@/modules/finance/components/send-bill-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.bills.send");
  return { title: t("title") };
}

/**
 * A photo of a bill, from the kitchen or the bar to the office. No two-step sign-in: the page shows only what the person sent
 * themselves, and never an amount.
 */
export default async function SendBillPage({
  params,
}: PageProps<"/app/[orgSlug]/finance/send-bill">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "finance");
  requirePermission(ws, "finance.send_bill");
  const t = await getTranslations("finance.bills.send");
  const { choices, sent } = await loadSendBill(ws);
  const one = choices.places.length === 1 ? choices.places[0].name : undefined;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} eyebrow={one} description={t("description")} />
      <FinanceTabs ws={ws} />
      <KeptBills userId={ws.user.id} orgId={ws.organisation.id} />
      {choices.places.length ? (
        <SendBillForm
          orgSlug={ws.organisation.slug}
          orgId={ws.organisation.id}
          userId={ws.user.id}
          choices={choices}
          lastPlace={sent[0]?.location_id ?? null}
        />
      ) : (
        <EmptyState title={t("none1")} body={t("none2")} />
      )}
      {sent.length ? (
        <ListRows title={t("byYou")} tone="mauve" className="max-w-2xl">
          {sent.map((b) => (
            <ListRow
              key={b.id}
              fullTitle
              phoneFit
              title={b.supplier ?? t("noSupplierChosen")}
              meta={[
                t("sentAt", { when: formatDateTime(b.sent_at) }),
                choices.places.length > 1 ? b.property : null,
                b.reason,
              ]
                .filter(Boolean)
                .join(". ")}
              status={{
                label: t(`status.${b.status}`),
                tone:
                  b.status === "typed_in"
                    ? "success"
                    : b.status === "waiting"
                      ? "warning"
                      : "neutral",
              }}
            />
          ))}
        </ListRows>
      ) : null}
    </div>
  );
}
