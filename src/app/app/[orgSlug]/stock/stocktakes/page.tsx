import { loaded } from "@/lib/supabase/loaded";
import { monthView, monthWords } from "@/core/month-view";
import { MonthSteps } from "@/components/app-shell/month-steps";
import { fetchRecent } from "@/lib/supabase/fetch-all";
import { stockAccess } from "@/modules/stock/data";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TintBox } from "@/components/ui/tint-box";
import { BoxBody } from "@/components/ui/open-row";
import { ListRow } from "@/components/ui/list-row";
import { Button } from "@/components/ui/button";
import { ListRows } from "../../_hubs/list-rows";
import { PageHeader } from "@/components/app-shell/page-header";
import { StockTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { ClientIdField } from "@/components/forms/client-id-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Label, Select } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople, listPeopleEver } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { startStocktake } from "@/modules/stock/actions";
import { STOCK_CATEGORIES } from "@/modules/stock/constants";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("stock");
  return { title: t("stocktakes.title") };
}

export default async function StocktakesPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/stock/stocktakes">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const adding = sp.new === "stocktake";
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "stock");
  const t = await getTranslations("stock");
  const tc = await getTranslations("common");
  const base = `/app/${ws.organisation.slug}/stock`;
  const months = monthView({
    month: sp.month,
    since: ws.organisation.created_at,
    path: `${base}/stocktakes`,
  });
  const { month } = months;
  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);
  const { here } = await stockAccess(ws, current?.id ?? null);
  const [{ data: takes, error }, people, { data: openTakes }] = await Promise.all([
    current
      ? fetchRecent(month ? null : 50, (a, b) => {
          const q = supabase
            .from("st_stocktakes")
            .select(
              "id, category, status, started_by, started_at, submitted_at, approved_at, items_counted, items_not_counted",
            )
            .eq("organisation_id", ws.organisation.id)
            .eq("location_id", current.id);
          return (month ? q.gte("started_at", month.from).lt("started_at", month.to) : q)
            .order("started_at", { ascending: false })
            .order("id")
            .range(a, b);
        })
      : Promise.resolve({ data: [], error: null }),
    month ? listPeopleEver(ws) : listPeople(ws),
    // In an earlier month the open one is not in the list.
    loaded(
      current && month
        ? supabase
            .from("st_stocktakes")
            .select("id, status")
            .eq("organisation_id", ws.organisation.id)
            .eq("location_id", current.id)
            .eq("status", "in_progress")
            .limit(1)
        : Promise.resolve({ data: null }),
    ),
  ]);
  const open = openTakes?.[0] ?? takes?.find((s) => s.status === "in_progress");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("stocktakes.title")}
        description={t("stocktakes.description")}
        actions={
          current && !open && !adding ? (
            <Button asChild>
              <Link href={`${base}/stocktakes?new=stocktake#new-stocktake`}>
                {t("stocktakes.start")}
              </Link>
            </Button>
          ) : null
        }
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
      ) : current && adding ? (
        <TintBox
          heading="h2"
          id="new-stocktake"
          tone="mauve"
          title={t("stocktakes.start")}
          className="scroll-mt-24"
        >
          <BoxBody>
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
              <div className="flex flex-wrap gap-2">
                <SubmitButton>{t("stocktakes.startButton")}</SubmitButton>
                <Button asChild variant="secondary">
                  <Link href={`${base}/stocktakes`}>{tc("cancel")}</Link>
                </Button>
              </div>
            </ActionForm>
          </BoxBody>
        </TintBox>
      ) : null}

      <MonthSteps view={months} />
      {error ? null : (
        <ListRows
          tone="peach"
          title={month ? monthWords(month.first) : t("stocktakes.title")}
          count={takes?.length ?? 0}
        >
          {takes?.length ? null : (
            <EmptyState
              title={month ? tc("months.none") : t("stocktakes.noneTitle")}
              body={month ? undefined : t("stocktakes.noneBody")}
            />
          )}
          {(takes ?? []).map((s) => (
            <ListRow
              key={s.id}
              href={`${base}/stocktakes/${s.id}`}
              fullTitle
              title={s.category ? t(`categories.${s.category}`) : t("stocktakes.everything")}
              meta={[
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
              trailing={
                <span className="shrink-0 font-bold">{t(`stocktakes.statuses.${s.status}`)}</span>
              }
            />
          ))}
        </ListRows>
      )}
    </div>
  );
}
