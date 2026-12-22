import { DepartmentLimit } from "@/components/department-limit";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Trash2 } from "lucide-react";
import Link from "@/components/ui/link";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { ClientIdField } from "@/components/forms/client-id-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/server";
import { formatPence } from "@/core/money";
import { displayName, listPeople } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { adjustStock, setItemArchived } from "@/modules/stock/actions";
import { ItemForm } from "@/modules/stock/components/item-form";
import {
  ADJUST_REASONS,
  LEVEL_TONE,
  formatQuantity,
  stockLevel,
  valuePence,
  type StockCategory,
  type StockUnit,
} from "@/modules/stock/constants";
import { ITEM_COLUMNS, type StockItem, stockAccess } from "@/modules/stock/data";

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
  const { saved } = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "stock");
  if (!uuidSchema.safeParse(itemId).success) notFound();
  const t = await getTranslations("stock");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/stock`;

  const supabase = await createClient();
  const { data: row } = await supabase
    .from("st_items")
    .select(ITEM_COLUMNS)
    .eq("id", itemId)
    .eq("organisation_id", ws.organisation.id)
    .maybeSingle();
  if (!row) notFound();
  const { manager, limit } = await stockAccess(ws, row.location_id);
  const [{ data: moves }, { data: suppliers }, people] = await Promise.all([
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
    manager
      ? supabase
          .from("suppliers")
          .select("id, name, archived_at")
          .eq("organisation_id", ws.organisation.id)
          .order("name")
      : Promise.resolve({ data: null }),
    listPeople(ws),
  ]);
  const raw = row as StockItem;
  const item = {
    ...raw,
    on_hand: Number(raw.on_hand),
    par_level: raw.par_level === null ? null : Number(raw.par_level),
    reorder_level: raw.reorder_level === null ? null : Number(raw.reorder_level),
  };
  const [{ data: location }, { data: costs, error: costError }] = await Promise.all([
    supabase.from("locations").select("name").eq("id", item.location_id).maybeSingle(),
    manager
      ? supabase.rpc("st_item_costs", {
          p_organisation_id: ws.organisation.id,
          p_location_id: item.location_id,
        })
      : Promise.resolve({ data: null, error: null }),
  ]);
  const cost =
    manager && !costError
      ? (costs?.find((c) => c.item_id === item.id)?.unit_cost_pence ?? 0)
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
        ? t("items.costPer", { cost: formatPence(cost), unit: t(`unitsOne.${item.unit}`) })
        : null,
    ],
    [
      t("items.value"),
      cost !== null ? formatPence(valuePence(Math.max(item.on_hand, 0), cost)) : null,
    ],
  ];

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: base, label: t("title") }}
        eyebrow={location?.name}
        title={item.name}
        actions={
          item.archived_at ? undefined : (
            <Button asChild variant="secondary">
              <Link href={`${base}/waste?item=${item.id}`}>
                <Trash2 aria-hidden />
                {t("quick.waste")}
              </Link>
            </Button>
          )
        }
      />
      {saved ? <Alert tone="success">{t("items.saved")}</Alert> : null}

      <Card>
        <CardContent className="flex flex-col gap-4 pt-6">
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="text-3xl font-semibold tabular-nums">
              {formatQuantity(item.on_hand)}
            </span>
            <span className="text-muted-foreground">{unitNow}</span>
            {level !== "ok" && level !== "untracked" ? (
              <Badge tone={LEVEL_TONE[level]}>{t(`levels.${level}`)}</Badge>
            ) : null}
            {item.archived_at ? <Badge>{t("items.archived")}</Badge> : null}
          </div>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            {facts
              .filter(([, value]) => value)
              .map(([label, value]) => (
                <div key={label}>
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-medium">{value}</dd>
                </div>
              ))}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("history.title")}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {history.length ? (
            <ul className="divide-border divide-y">
              {history.map((m) => (
                <li key={m.id} className="flex items-start gap-3 px-4 py-3 sm:px-6">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <Badge tone={m.quantity_change < 0 ? "warning" : "info"}>
                        {t(`movements.${m.kind}`)}
                      </Badge>
                      {m.reason ? (
                        <span className="text-sm">
                          {m.kind === "waste"
                            ? t(`wasteReasons.${m.reason}`)
                            : t(`adjustReasons.${m.reason}`)}
                        </span>
                      ) : null}
                      {m.reference ? (
                        <span className="text-muted-foreground text-sm">{m.reference}</span>
                      ) : null}
                    </span>
                    {m.note ? <span className="text-sm">{m.note}</span> : null}
                    <span className="text-muted-foreground text-xs">
                      {[formatDateTime(m.occurred_at), displayName(people, m.recorded_by)]
                        .filter(Boolean)
                        .join(" · ")}
                      {m.stocktake_id ? (
                        <>
                          {" · "}
                          <Link className="underline" href={`${base}/stocktakes/${m.stocktake_id}`}>
                            {t("history.stocktake")}
                          </Link>
                        </>
                      ) : null}
                    </span>
                  </div>
                  <div className="flex flex-col items-end text-sm tabular-nums">
                    <span className="font-semibold">
                      {m.kind === "opening" || m.quantity_change < 0 ? "" : "+"}
                      {formatQuantity(m.quantity_change)}
                    </span>
                    <span className="text-muted-foreground text-xs">
                      {t("history.after", { quantity: formatQuantity(m.quantity_after) })}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground px-6 pb-6 text-sm">{t("history.none")}</p>
          )}
        </CardContent>
      </Card>

      {limit ? <DepartmentLimit area="stock" failed={limit.failed} /> : null}
      {costError ? (
        <Alert tone="danger">{(await getTranslations("departmentLimits"))("costFailed")}</Alert>
      ) : null}
      {manager && !item.archived_at ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("adjust.title")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm action={adjustStock}>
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
          </CardContent>
        </Card>
      ) : null}

      {manager ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("items.editTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            {!item.archived_at ? (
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
            ) : null}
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
          </CardContent>
        </Card>
      ) : null}
      <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
    </div>
  );
}
