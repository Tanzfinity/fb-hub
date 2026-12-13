import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Trash2 } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { StockTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { ClientIdField } from "@/components/forms/client-id-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime, formatLongDate } from "@/core/time";
import { recordWaste } from "@/modules/stock/actions";
import { WASTE_REASONS, formatQuantity } from "@/modules/stock/constants";
import { loadStock } from "@/modules/stock/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("stock");
  return { title: t("waste.title") };
}

export default async function StockWastePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/stock/waste">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "stock");
  const t = await getTranslations("stock");
  const base = `/app/${ws.organisation.slug}/stock`;
  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);
  const [{ items, failed }, { data: recent }, people] = await Promise.all([
    loadStock(ws, supabase, { locationId: current?.id ?? null }),
    current
      ? supabase
          .from("st_movements")
          .select("id, item_id, quantity_change, reason, note, recorded_by, occurred_at")
          .eq("organisation_id", ws.organisation.id)
          .eq("location_id", current.id)
          .eq("kind", "waste")
          .order("occurred_at", { ascending: false })
          .order("id")
          .limit(30)
      : Promise.resolve({ data: [] }),
    listPeople(ws),
  ]);
  const preselect =
    typeof sp.item === "string" && items.some((i) => i.id === sp.item) ? sp.item : "";
  const itemById = new Map(items.map((i) => [i.id, i]));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={[formatLongDate(new Date()), current?.name].filter(Boolean).join(" · ")}
        title={t("waste.title")}
        description={t("waste.description")}
      />
      <StockTabs ws={ws} />
      {failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}

      {items.length === 0 ? (
        <EmptyState icon={Trash2} title={t("items.noneTitle")} body={t("waste.noItems")} />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{t("waste.record")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm action={recordWaste}>
              <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
              <ClientIdField />
              <div className="flex flex-col gap-2">
                <Label htmlFor="waste-item">{t("waste.item")}</Label>
                <Select id="waste-item" name="itemId" required defaultValue={preselect}>
                  <option value="" disabled>
                    {t("waste.chooseItem")}
                  </option>
                  {items.map((i) => (
                    <option key={i.id} value={i.id}>
                      {t("waste.itemOption", {
                        name: i.name,
                        quantity: formatQuantity(i.on_hand),
                        unit: i.on_hand === 1 ? t(`unitsOne.${i.unit}`) : t(`units.${i.unit}`),
                      })}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="waste-qty">{t("waste.quantity")}</Label>
                  <Input
                    id="waste-qty"
                    name="quantity"
                    inputMode="decimal"
                    required
                    aria-describedby="waste-qty-hint"
                  />
                  <p id="waste-qty-hint" className="text-muted-foreground text-xs">
                    {t("waste.quantityHint")}
                  </p>
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="waste-reason">{t("waste.reason")}</Label>
                  <Select id="waste-reason" name="reason" defaultValue="out_of_date">
                    {WASTE_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {t(`wasteReasons.${r}`)}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="waste-note">
                  {t("waste.note")}
                  <span className="text-muted-foreground ml-1 font-normal">
                    ({t("waste.noteHint")})
                  </span>
                </Label>
                <Textarea id="waste-note" name="note" maxLength={500} rows={2} />
              </div>
              <SubmitButton className="self-start">{t("waste.save")}</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("waste.recent")}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {recent?.length ? (
            <ul className="divide-border divide-y">
              {recent.map((m) => {
                const item = itemById.get(m.item_id);
                return (
                  <li key={m.id} className="flex items-start gap-3 px-4 py-3 sm:px-6">
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      {item ? (
                        <Link
                          href={`${base}/items/${item.id}`}
                          className="font-semibold hover:underline"
                        >
                          {item.name}
                        </Link>
                      ) : (
                        <span className="font-semibold">{t("waste.archivedItem")}</span>
                      )}
                      <span className="text-sm">
                        {m.reason ? t(`wasteReasons.${m.reason}`) : null}
                        {m.note ? ` · ${m.note}` : ""}
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {[formatDateTime(m.occurred_at), displayName(people, m.recorded_by)]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                    <span className="font-semibold tabular-nums">
                      {formatQuantity(Math.abs(Number(m.quantity_change)))}
                      {item ? ` ${t(`units.${item.unit}`)}` : ""}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-muted-foreground px-6 pb-6 text-sm">{t("waste.none")}</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
