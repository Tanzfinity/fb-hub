import { stockAccess } from "@/modules/stock/data";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ChevronRight, ClipboardList } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { StockTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { ClientIdField } from "@/components/forms/client-id-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Label, Select } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime, formatLongDate } from "@/core/time";
import { startStocktake } from "@/modules/stock/actions";
import { STOCK_CATEGORIES, STOCKTAKE_STATUS_TONE } from "@/modules/stock/constants";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("stock");
  return { title: t("stocktakes.title") };
}

export default async function StocktakesPage({
  params,
}: PageProps<"/app/[orgSlug]/stock/stocktakes">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "stock");
  const t = await getTranslations("stock");
  const base = `/app/${ws.organisation.slug}/stock`;
  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);
  const { here } = await stockAccess(ws, current?.id ?? null);
  const [{ data: takes, error }, people] = await Promise.all([
    current
      ? supabase
          .from("st_stocktakes")
          .select(
            "id, category, status, started_by, started_at, submitted_at, approved_at, items_counted, items_not_counted",
          )
          .eq("organisation_id", ws.organisation.id)
          .eq("location_id", current.id)
          .order("started_at", { ascending: false })
          .order("id")
          .limit(50)
      : Promise.resolve({ data: [], error: null }),
    listPeople(ws),
  ]);
  const open = takes?.find((s) => s.status === "in_progress");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={[formatLongDate(new Date()), current?.name].filter(Boolean).join(" · ")}
        title={t("stocktakes.title")}
        description={t("stocktakes.description")}
      />
      <StockTabs ws={here} />
      {error ? <Alert tone="danger">{t("loadError")}</Alert> : null}

      {open ? (
        <Alert tone="info">
          <span>{t("stocktakes.openBanner")}</span>{" "}
          <Link className="font-semibold underline" href={`${base}/stocktakes/${open.id}`}>
            {t("stocktakes.carryOn")}
          </Link>
        </Alert>
      ) : current ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("stocktakes.start")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm action={startStocktake}>
              <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
              <input type="hidden" name="locationId" value={current.id} />
              <ClientIdField />
              <p className="text-muted-foreground text-sm">{t("stocktakes.startHint")}</p>
              <div className="flex max-w-xs flex-col gap-2">
                <Label htmlFor="st-category">{t("stocktakes.what")}</Label>
                <Select id="st-category" name="category" defaultValue="">
                  <option value="">{t("stocktakes.everything")}</option>
                  {STOCK_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {t(`categories.${c}`)}
                    </option>
                  ))}
                </Select>
              </div>
              <SubmitButton className="self-start">{t("stocktakes.startButton")}</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      {!takes?.length ? (
        <EmptyState
          icon={ClipboardList}
          title={t("stocktakes.noneTitle")}
          body={t("stocktakes.noneBody")}
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-border divide-y">
              {takes.map((s) => (
                <li key={s.id}>
                  <Link
                    href={`${base}/stocktakes/${s.id}`}
                    className="hover:bg-surface-muted flex items-center gap-3 px-4 py-3 sm:px-6"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="font-semibold">
                        {s.category ? t(`categories.${s.category}`) : t("stocktakes.everything")}
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {[
                          t("stocktakes.startedBy", {
                            name: displayName(people, s.started_by) || "—",
                            date: formatDateTime(s.started_at),
                          }),
                          s.items_counted !== null
                            ? t("stocktakes.countedSummary", {
                                counted: s.items_counted,
                                missed: s.items_not_counted ?? 0,
                              })
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                    <Badge
                      tone={STOCKTAKE_STATUS_TONE[s.status as keyof typeof STOCKTAKE_STATUS_TONE]}
                    >
                      {t(`stocktakes.statuses.${s.status}`)}
                    </Badge>
                    <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
