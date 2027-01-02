import { DepartmentLimit } from "@/components/department-limit";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { TintBox } from "@/components/ui/tint-box";
import { BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ListRow } from "@/components/ui/list-row";
import { ListRows } from "../../../_hubs/list-rows";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { ClientIdField } from "@/components/forms/client-id-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { formatPence } from "@/core/money";
import { displayName, listPeopleEver } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { adjustStock, setItemArchived } from "@/modules/stock/actions";
import { ItemForm } from "@/modules/stock/components/item-form";
import {
  ADJUST_REASONS,
  formatQuantity,
  stockLevel,
  valuePence,
  type StockCategory,
  type StockUnit,
} from "@/modules/stock/constants";
import { formatUnitCost } from "@/modules/stock/cost";
import { ITEM_COLUMNS, type StockItem, requireStock, stockAccess } from "@/modules/stock/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("stock");
  return { title: t("title") };
}

type Movement = {
  id: string;
  kind: "opening" | "delivery" | "waste" | "count" | "adjustment";
  quantity_change: number;
  quantity_after: number;
  reason: string | null;
  note: string | null;
  reference: string | null;
  stocktake_id: string | null;
  recorded_by: string | null;
  occurred_at: string;
};

export default async function StockItemPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/stock/items/[itemId]">) {
  const { orgSlug, itemId } = await params;
  const { saved, tab } = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "stock");
  requireStock(ws);
  if (!uuidSchema.safeParse(itemId).success) notFound();
  const t = await getTranslations("stock");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/stock`;

  const supabase = await createClient();
  const { data: row } = await loaded(
    supabase
      .from("st_items")
      .select(ITEM_COLUMNS)
      .eq("id", itemId)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle(),
  );
  if (!row) notFound();
  const { manager, limit } = await stockAccess(ws, row.location_id);
  const [{ data: moves }, { data: suppliers }, people] = await Promise.all([
    loaded(
      supabase
        .from("st_movements")
        .select(
          "id, kind, quantity_change, quantity_after, reason, note, reference, stocktake_id, recorded_by, occurred_at",
        )
        .eq("item_id", itemId)
        .eq("organisation_id", ws.organisation.id)
        .order("occurred_at", { ascending: false })
        .order("id")
        .limit(100),
    ),
    loaded(
      manager
        ? supabase
            .from("suppliers")
            .select("id, name, archived_at")
            .eq("organisation_id", ws.organisation.id)
            .order("name")
        : Promise.resolve({ data: null }),
    ),
    listPeopleEver(ws),
  ]);
  const raw = row as StockItem;
  const item = {
    ...raw,
    on_hand: Number(raw.on_hand),
    par_level: raw.par_level === null ? null : Number(raw.par_level),
    reorder_level: raw.reorder_level === null ? null : Number(raw.reorder_level),
  };
  const [{ data: location }, { data: costs, error: costError }] = await Promise.all([
    loaded(supabase.from("locations").select("name").eq("id", item.location_id).maybeSingle()),
    manager
      ? supabase.rpc("st_item_costs", {
          p_organisation_id: ws.organisation.id,
          p_location_id: item.location_id,
        })
      : Promise.resolve({ data: null, error: null }),
  ]);
  const cost =
    manager && !costError
      ? Number(costs?.find((c) => c.item_id === item.id)?.unit_cost_exact ?? 0)
      : null;
  const supplierName = suppliers?.find((s) => s.id === item.supplier_id)?.name ?? null;
  const level = stockLevel(item);
  const unit = t(`units.${item.unit}`);
  const unitNow = item.on_hand === 1 ? t(`unitsOne.${item.unit}`) : unit;
  const history = ((moves ?? []) as Movement[]).map((m) => ({
    ...m,
    quantity_change: Number(m.quantity_change),
    quantity_after: Number(m.quantity_after),
  }));

  const short = level === "low" || level === "out";
  const here = `${base}/items/${item.id}`;
  const movements = tab === "movements";

  const facts: [string, string | null][] = [
    [t("items.category"), t(`categories.${item.category}`)],
    [t("items.unit"), unit],
    [t("items.storageArea"), item.storage_area],
    [t("items.reorder"), item.reorder_level !== null ? formatQuantity(item.reorder_level) : null],
    [t("items.par"), item.par_level !== null ? formatQuantity(item.par_level) : null],
    [t("items.supplier"), supplierName],
    [t("items.supplierCode"), item.supplier_code],
    [t("items.lastCounted"), item.last_counted_at ? formatDateTime(item.last_counted_at) : null],
    [
      t("items.cost"),
      cost !== null
        ? t("items.costPer", { cost: formatUnitCost(cost), unit: t(`unitsOne.${item.unit}`) })
        : null,
    ],
    [
      t("items.value"),
      cost !== null ? formatPence(valuePence(Math.max(item.on_hand, 0), cost)) : null,
    ],
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: base, label: t("title") }}
        description={[location?.name, item.archived_at ? t("items.archived") : null]
          .filter(Boolean)
          .join(" · ")}
        title={item.name}
        actions={
          item.archived_at ? undefined : (
            <Button asChild variant="secondary">
              <Link href={`${base}/waste?item=${item.id}`}>{t("quick.waste")}</Link>
            </Button>
          )
        }
      />
      {saved ? <Alert tone="success">{t("items.saved")}</Alert> : null}

      <LinkTabs
        label={item.name}
        tabs={[
          { href: here, label: t("items.details"), active: !movements },
          { href: `${here}?tab=movements`, label: t("history.title"), active: movements },
        ]}
      />
      {limit ? <DepartmentLimit area="stock" failed={limit.failed} /> : null}
      {costError ? (
        <Alert tone="danger">{(await getTranslations("departmentLimits"))("costFailed")}</Alert>
      ) : null}

      {movements ? (
        <>
          {manager && !item.archived_at ? (
            <TintBox heading="h2" tone="mauve" title={t("adjust.title")}>
              <BoxBody>
                <ActionForm action={adjustStock} className="max-w-3xl">
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="itemId" value={item.id} />
                  <ClientIdField />
                  <p className="text-muted-foreground text-sm">{t("adjust.hint")}</p>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="adj-direction">{t("adjust.direction")}</Label>
                      <Select id="adj-direction" name="direction" defaultValue="remove">
                        <option value="add">{t("adjust.add")}</option>
                        <option value="remove">{t("adjust.remove")}</option>
                      </Select>
                    </div>
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="adj-qty">{t("quantityIn", { unit })}</Label>
                      <Input id="adj-qty" name="quantity" inputMode="decimal" required />
                    </div>
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="adj-reason">{t("adjust.reason")}</Label>
                      <Select id="adj-reason" name="reason" defaultValue="correction">
                        {ADJUST_REASONS.map((r) => (
                          <option key={r} value={r}>
                            {t(`adjustReasons.${r}`)}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="adj-note">{t("adjust.note")}</Label>
                    <Textarea
                      id="adj-note"
                      name="note"
                      required
                      minLength={3}
                      maxLength={500}
                      rows={2}
                    />
                  </div>
                  <SubmitButton className="self-start">{t("adjust.save")}</SubmitButton>
                </ActionForm>
              </BoxBody>
            </TintBox>
          ) : null}
          <ListRows tone="peach" title={t("history.title")} count={history.length}>
            {history.length ? null : <EmptyState title={t("history.none")} />}
            {history.map((m) => (
              <ListRow
                key={m.id}
                fullTitle
                title={[
                  t(`movements.${m.kind}`),
                  m.reason
                    ? m.kind === "waste"
                      ? t(`wasteReasons.${m.reason}`)
                      : t(`adjustReasons.${m.reason}`)
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                meta={
                  <>
                    {[
                      m.reference,
                      m.note,
                      formatDateTime(m.occurred_at),
                      displayName(people, m.recorded_by),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    {m.stocktake_id ? (
                      <>
                        {" · "}
                        <Link
                          className="underline underline-offset-4"
                          href={`${base}/stocktakes/${m.stocktake_id}`}
                        >
                          {t("history.stocktake")}
                        </Link>
                      </>
                    ) : null}
                  </>
                }
                trailing={
                  <span className="shrink-0 text-right tabular-nums">
                    <span className="block font-bold">
                      {m.kind === "opening" || m.quantity_change < 0 ? "" : "+"}
                      {formatQuantity(m.quantity_change)}
                    </span>
                    <span className="text-muted-foreground block text-sm">
                      {t("history.after", { quantity: formatQuantity(m.quantity_after) })}
                    </span>
                  </span>
                }
              />
            ))}
          </ListRows>
        </>
      ) : (
        <>
          <TintBox heading="h2" tone="peach" title={t("items.details")}>
            <FactRows
              facts={[
                {
                  label: t("order.onHand"),
                  value: `${formatQuantity(item.on_hand)} ${unitNow}${short ? ` · ${t(`levels.${level}`)}` : ""}`,
                  alert: short,
                },
                ...facts.map(([label, value]) => (value ? { label, value } : null)),
              ]}
            />
          </TintBox>
          {manager ? (
            <TintBox heading="h2" tone="mauve" title={t("items.change")}>
              <OpenRows>
                {!item.archived_at ? (
                  <OpenRow title={t("items.editTitle")}>
                    <div className="max-w-3xl">
                      <ItemForm
                        orgSlug={slug}
                        properties={[]}
                        suppliers={suppliers ?? []}
                        values={{
                          id: item.id,
                          location_id: item.location_id,
                          name: item.name,
                          category: item.category as StockCategory,
                          unit: item.unit as StockUnit,
                          storage_area: item.storage_area,
                          supplier_id: item.supplier_id,
                          supplier_code: item.supplier_code,
                          unit_cost_pence: cost ?? 0,
                          par_level: item.par_level,
                          reorder_level: item.reorder_level,
                        }}
                      />
                    </div>
                  </OpenRow>
                ) : null}
                <OpenRow title={item.archived_at ? t("items.restore") : t("items.archive")}>
                  <ActionForm action={setItemArchived}>
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="itemId" value={item.id} />
                    <input type="hidden" name="archived" value={item.archived_at ? "0" : "1"} />
                    <p className="text-muted-foreground text-sm">
                      {item.archived_at ? t("items.restoreHint") : t("items.archiveHint")}
                    </p>
                    <SubmitButton size="sm" variant="secondary" className="self-start">
                      {item.archived_at ? t("items.restore") : t("items.archive")}
                    </SubmitButton>
                  </ActionForm>
                </OpenRow>
              </OpenRows>
            </TintBox>
          ) : null}
        </>
      )}
      <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
    </div>
  );
}
