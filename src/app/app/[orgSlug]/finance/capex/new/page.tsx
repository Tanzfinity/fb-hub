import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { listPeople } from "@/core/people";
import { getWorkspace, requirePermission } from "@/core/tenancy";
import { londonToday } from "@/core/time";
import { buyingPlaces, capexView } from "@/modules/finance/capex-page";
import { PurchaseForm } from "@/modules/finance/components/purchase-form";
import { monthOptions } from "@/modules/finance/months";
import { capexGate } from "@/modules/finance/open";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.capex.form");
  return { title: t("newTitle") };
}

/** A new purchase, from nothing or from a line of the approved budget (?item=). */
export default async function NewPurchasePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/capex/new">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("finance.capex");
  const tf = await getTranslations("finance");
  const base = `/app/${ws.organisation.slug}/finance/capex`;
  // Two-step sign-in comes back to the same line of the budget.
  const start = new URLSearchParams(
    ["item", "year", "property"].flatMap((k) => (typeof sp[k] === "string" ? [[k, sp[k]]] : [])),
  ).toString();
  const gate = await capexGate(ws, {
    title: t("form.newTitle"),
    next: `${base}/new${start ? `?${start}` : ""}`,
  });
  if (gate) return gate;
  requirePermission(ws, "finance.capex");

  const [{ places, year }, people] = await Promise.all([
    // Every line of the budget, whatever the property: the form shows those of the property that is chosen.
    capexView(ws, { ...sp, property: "all" }),
    listPeople(ws),
  ]);
  const item = year.items.find((i) => i.id === sp.item && !i.purchase_id);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("form.newTitle")}
        description={t("form.newHint")}
        back={{ href: base, label: t("title") }}
      />
      <FinanceTabs ws={ws} />
      <PurchaseForm
        orgSlug={ws.organisation.slug}
        choices={{
          places: buyingPlaces(places, year.whole, tf("wholeBusiness")),
          months: monthOptions(londonToday(), 12, 24),
          items: year.items,
          people: people.map((p) => ({ id: p.userId, name: p.name })),
        }}
        start={
          item
            ? {
                name: item.name,
                area: item.area,
                planned_month: item.month,
                cost_pence: item.amount_pence,
                budget_item_id: item.id,
                // A line of the whole business's budget: the person says which property it is for.
                place: item.location_id ?? undefined,
              }
            : { place: places.find((p) => p.id === sp.property)?.id }
        }
        cancel={
          <Button asChild variant="secondary" size="lg">
            <Link href={base}>{t("form.cancel")}</Link>
          </Button>
        }
      />
    </div>
  );
}
