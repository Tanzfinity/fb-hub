import { DepartmentLimit } from "@/components/department-limit";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { TintBox } from "@/components/ui/tint-box";
import { BoxBody } from "@/components/ui/open-row";
import { TableScroll } from "@/components/ui/table-scroll";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import { Label, Textarea } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { formatPence } from "@/core/money";
import { displayName, listPeopleEver } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { approveStocktake, cancelStocktake } from "@/modules/stock/actions";
import { CountSheet } from "@/modules/stock/components/count-sheet";
import { formatQuantity, latestCounts } from "@/modules/stock/constants";
import { loadStock, requireStock, stockAccess } from "@/modules/stock/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("stock");
  return { title: t("stocktakes.title") };
}

export default async function StocktakePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/stock/stocktakes/[stocktakeId]">) {
  const { orgSlug, stocktakeId } = await params;
  const { submitted } = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "stock");
  requireStock(ws);
  if (!uuidSchema.safeParse(stocktakeId).success) notFound();
  const t = await getTranslations("stock");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/stock`;
  const supabase = await createClient();

  const { data: take } = await loaded(
    supabase
      .from("st_stocktakes")
      .select("*")
      .eq("id", stocktakeId)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle(),
  );
  if (!take) notFound();
  const { manager, limit } = await stockAccess(ws, take.location_id);
  const inProgress = take.status === "in_progress";

  const [{ items, failed }, counts, lines, { data: location }, people] = await Promise.all([
    loadStock(ws, supabase, { locationId: take.location_id }),
    inProgress
      ? loaded(
          fetchAll<{ item_id: string; quantity: number; counted_at: string; received_at: string }>(
            (from, to) =>
              supabase
                .from("st_stocktake_counts")
                .select("item_id, quantity, counted_at, received_at")
                .eq("stocktake_id", take.id)
                .eq("organisation_id", ws.organisation.id)
                .order("id")
                .range(from, to),
          ),
        ).then(({ data }) => data ?? [])
      : Promise.resolve([]),
    inProgress
      ? Promise.resolve([])
      : loaded(
          fetchAll<{
            item_id: string;
            expected: number;
            counted: number;
            difference: number;
            value_pence: number | null;
            moved: number;
          }>((from, to) =>
            supabase
              .rpc("st_stocktake_lines", {
                p_organisation_id: ws.organisation.id,
                p_stocktake_id: take.id,
              })
              .order("item_id")
              .range(from, to),
          ),
        ).then(({ data }) => data ?? []),
    loaded(supabase.from("locations").select("name").eq("id", take.location_id).maybeSingle()),
    listPeopleEver(ws),
  ]);

  // A count without its items would look finished.
  if (failed) throw new Error("The stock items could not be loaded");

  const scope = items.filter((i) => !take.category || i.category === take.category);
  const counted = Object.fromEntries(
    latestCounts(counts.map((c) => ({ ...c, quantity: Number(c.quantity) }))),
  );
  const itemById = new Map(items.map((i) => [i.id, i]));
  const results = lines
    .map((l) => ({
      ...l,
      expected: Number(l.expected),
      counted: Number(l.counted),
      difference: Number(l.difference),
      // Absent until the database function that works it out is there.
      moved: Number(l.moved ?? 0),
      item: itemById.get(l.item_id),
    }))
    .sort(
      (a, b) => Math.abs(b.value_pence ?? b.difference) - Math.abs(a.value_pence ?? a.difference),
    );
  const anyMoved = results.some((r) => r.moved !== 0);
  const varianceTotal = manager ? results.reduce((sum, r) => sum + (r.value_pence ?? 0), 0) : null;
  const canCancel = inProgress && (manager || take.started_by === ws.user.id);

  const timeline = [
    t("stocktakes.startedBy", {
      name: displayName(people, take.started_by) || "—",
      date: formatDateTime(take.started_at),
    }),
    take.submitted_at
      ? t("stocktakes.submittedBy", {
          name: displayName(people, take.submitted_by) || "—",
          date: formatDateTime(take.submitted_at),
        })
      : null,
    take.approved_at
      ? t("stocktakes.approvedBy", {
          name: displayName(people, take.approved_by) || "—",
          date: formatDateTime(take.approved_at),
        })
      : null,
    take.cancelled_at
      ? t("stocktakes.cancelledBy", {
          name: displayName(people, take.cancelled_by) || "—",
          date: formatDateTime(take.cancelled_at),
        })
      : null,
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `${base}/stocktakes`, label: t("stocktakes.title") }}
        description={location?.name}
        title={
          take.category
            ? t("stocktakes.titleCategory", { category: t(`categories.${take.category}`) })
            : t("stocktakes.titleAll")
        }
      />
      {submitted ? (
        <Alert tone="success">
          {t(anyMoved ? "stocktakes.submittedMovedNotice" : "stocktakes.submittedNotice")}
        </Alert>
      ) : null}
      <p>
        <span className="font-bold">{t(`stocktakes.statuses.${take.status}`)}</span>
        <span className="text-muted-foreground"> · {timeline.join(" · ")}</span>
      </p>
      {take.note ? <p className="whitespace-pre-wrap">{take.note}</p> : null}
      {take.approval_note ? (
        <p className="whitespace-pre-wrap">
          <span className="font-semibold">{t("stocktakes.approvalNote")}: </span>
          {take.approval_note}
        </p>
      ) : null}

      {inProgress ? (
        scope.length === 0 ? (
          <Alert tone="info">{t("count.noItems")}</Alert>
        ) : (
          <CountSheet
            orgSlug={slug}
            stocktakeId={take.id}
            showExpected={manager}
            counted={counted}
            items={scope.map((i) => ({
              id: i.id,
              name: i.name,
              unit: i.unit,
              storage_area: i.storage_area,
              on_hand: i.on_hand,
            }))}
          />
        )
      ) : take.status !== "cancelled" ? (
        <TintBox
          heading="h2"
          tone="peach"
          title={t("results.title")}
          count={results.length}
          description={
            <>
              {t("stocktakes.countedSummary", {
                counted: take.items_counted ?? 0,
                missed: take.items_not_counted ?? 0,
              })}
              {varianceTotal !== null ? (
                <>
                  {" · "}
                  <span className="font-semibold">
                    {t("results.variance", { value: formatPence(varianceTotal) })}
                  </span>
                </>
              ) : null}
            </>
          }
        >
          <BoxBody className="pt-1">
            {anyMoved ? <Alert live={false}>{t("results.movedNote")}</Alert> : null}
            <TableScroll label={t("results.title")}>
              <table className="w-full">
                <caption className="sr-only">{t("results.title")}</caption>
                <thead>
                  <tr className="text-muted-foreground border-border border-b text-left text-sm">
                    <th scope="col" className="py-2 pr-3 font-medium">
                      {t("results.item")}
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium max-sm:hidden">
                      {t("results.expected")}
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium max-sm:hidden">
                      {t("results.counted")}
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">
                      {t("results.difference")}
                    </th>
                    {anyMoved ? (
                      <th scope="col" className="py-2 pr-3 text-right font-medium">
                        {t("results.moved")}
                      </th>
                    ) : null}
                    {manager ? (
                      <th scope="col" className="py-2 text-right font-medium">
                        {t("results.value")}
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {results.map((r) => (
                    <tr key={r.item_id} className="border-border border-b last:border-0">
                      <th scope="row" className="py-2 pr-3 text-left font-normal">
                        {r.item ? (
                          <Link href={`${base}/items/${r.item_id}`} className="hover:underline">
                            {r.item.name}
                          </Link>
                        ) : (
                          t("waste.archivedItem")
                        )}
                        {/* Phones: the two counts under the name, so the difference fits. */}
                        <span className="text-muted-foreground block text-sm tabular-nums sm:hidden">
                          {t("results.expected")} {formatQuantity(r.expected)} ·{" "}
                          {t("results.counted")} {formatQuantity(r.counted)}
                        </span>
                      </th>
                      <td className="py-2 pr-3 text-right tabular-nums max-sm:hidden">
                        {formatQuantity(r.expected)}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums max-sm:hidden">
                        {formatQuantity(r.counted)}
                      </td>
                      <td
                        className={`py-2 pr-3 text-right tabular-nums ${r.difference < 0 ? "font-bold text-(--danger-text)" : ""}`}
                      >
                        {r.difference > 0 ? "+" : ""}
                        {formatQuantity(r.difference)}
                      </td>
                      {anyMoved ? (
                        <td className="py-2 pr-3 text-right tabular-nums">
                          {r.moved > 0 ? "+" : ""}
                          {formatQuantity(r.moved)}
                        </td>
                      ) : null}
                      {manager ? (
                        <td className="py-2 text-right whitespace-nowrap tabular-nums">
                          {r.value_pence !== null ? formatPence(r.value_pence) : "—"}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          </BoxBody>
        </TintBox>
      ) : null}

      {limit && take.status === "submitted" ? (
        <DepartmentLimit area="stock" failed={limit.failed} />
      ) : null}
      {manager && take.status === "submitted" ? (
        <TintBox heading="h2" tone="mauve" title={t("stocktakes.approveTitle")}>
          <BoxBody>
            <ActionForm action={approveStocktake} className="max-w-3xl">
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="stocktakeId" value={take.id} />
              <p className="text-muted-foreground text-sm">{t("stocktakes.approveHint")}</p>
              <div className="flex flex-col gap-2">
                <Label htmlFor="approve-note">
                  {t("stocktakes.approvalNote")}
                  <span className="text-muted-foreground ml-1 font-normal">({t("optional")})</span>
                </Label>
                <Textarea id="approve-note" name="note" rows={2} maxLength={1000} />
              </div>
              <SubmitButton className="self-start">{t("stocktakes.approve")}</SubmitButton>
            </ActionForm>
          </BoxBody>
        </TintBox>
      ) : null}

      {canCancel ? (
        <ActionForm action={cancelStocktake}>
          <input type="hidden" name="orgSlug" value={slug} />
          <input type="hidden" name="stocktakeId" value={take.id} />
          <p className="text-muted-foreground text-sm">{t("stocktakes.cancelHint")}</p>
          <SubmitButton size="sm" variant="secondary" className="self-start">
            {t("stocktakes.cancel")}
          </SubmitButton>
        </ActionForm>
      ) : null}
      <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
    </div>
  );
}
