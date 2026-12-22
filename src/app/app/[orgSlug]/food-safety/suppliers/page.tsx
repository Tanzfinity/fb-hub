import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Truck } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { FoodSafetyTabs } from "@/components/app-shell/section-tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHead,
} from "@/components/ui/data-table";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import { TableScroll } from "@/components/ui/table-scroll";
import { createClient } from "@/lib/supabase/server";
import { ForbiddenError } from "@/core/permissions";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { SupplierStatusBadge } from "@/modules/food-safety/components/suppliers/status-badge";
import { SupplierDetailsForm } from "@/modules/food-safety/components/suppliers/supplier-forms";
import { SUPPLIER_STATUSES } from "@/modules/food-safety/suppliers/constants";
import { DELIVERY_WINDOW_DAYS, loadSupplierList } from "@/modules/food-safety/suppliers/data";
import { SetupNote } from "@/modules/food-safety/components/setup-note";
import { setupAccess } from "@/modules/food-safety/setup";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("foodSafety");
  return { title: t("suppliers.title") };
}

const FILTERS = ["all", ...SUPPLIER_STATUSES, "attention"] as const;
type Filter = (typeof FILTERS)[number];

/**
 * The approved supplier list: each supplier's approval status, review date, documents and
 * delivery checks over the last 90 days. Red rows need action. Food safety staff can look;
 * managers decide.
 */
export default async function SuppliersPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/food-safety/suppliers">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "food_safety");
  const canManage = can(ws, "food_safety.manage");
  if (!canManage && !can(ws, "food_safety.record")) throw new ForbiddenError("food_safety.record");
  const t = await getTranslations("foodSafety");
  const filter: Filter = FILTERS.includes(sp.status as Filter) ? (sp.status as Filter) : "all";
  const base = `/app/${ws.organisation.slug}/food-safety/suppliers`;
  const today = londonToday();

  const supabase = await createClient();
  const [{ rows, error }, setup] = await Promise.all([
    loadSupplierList(supabase, ws.organisation.id, today),
    setupAccess(ws, null),
  ]);
  const shown = rows.filter((r) =>
    filter === "all" ? true : filter === "attention" ? r.red : r.status === filter,
  );
  const count = (f: Filter) =>
    f === "all"
      ? rows.length
      : rows.filter((r) => (f === "attention" ? r.red : r.status === f)).length;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={t("title")}
        title={t("suppliers.title")}
        description={t("suppliers.description")}
      />
      <FoodSafetyTabs ws={ws} />
      {error ? <Alert tone="danger">{t("suppliers.loadError")}</Alert> : null}

      <LinkTabs
        label={t("suppliers.filterLabel")}
        tabs={FILTERS.map((f) => ({
          href: f === "all" ? base : `${base}?status=${f}`,
          label: t("suppliers.filters", { filter: f, count: count(f) }),
          active: f === filter,
        }))}
      />

      <Card>
        <CardContent className="p-0 sm:p-0">
          {shown.length ? (
            <TableScroll label={t("suppliers.tableLabel")}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("suppliers.columns.name")}</TableHead>
                    <TableHead>{t("suppliers.columns.status")}</TableHead>
                    <TableHead>{t("suppliers.columns.review")}</TableHead>
                    <TableHead>{t("suppliers.columns.documents")}</TableHead>
                    <TableHead>
                      {t("suppliers.columns.deliveries", { days: DELIVERY_WINDOW_DAYS })}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((r) => (
                    <TableRow key={r.id} tone={r.red ? "danger" : undefined}>
                      <TableRowHead>
                        <Link
                          href={`${base}/${r.id}`}
                          className="underline-offset-4 hover:underline"
                        >
                          {r.name}
                        </Link>
                      </TableRowHead>
                      <TableCell>
                        <SupplierStatusBadge status={r.status} />
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {r.reviewDueOn ? formatDate(r.reviewDueOn) : "—"}
                        {r.attention.reviewOverdue ? (
                          <span className="text-danger block text-xs font-bold">
                            {t("suppliers.overdue")}
                          </span>
                        ) : r.attention.reviewDue ? (
                          <span className="text-muted-foreground block text-xs">
                            {t("suppliers.dueSoon")}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        {r.documents}
                        {r.attention.expired ? (
                          <span className="text-danger block text-xs font-bold">
                            {t("suppliers.expiredDocs", { count: r.attention.expired })}
                          </span>
                        ) : r.attention.expiring ? (
                          <span className="text-muted-foreground block text-xs">
                            {t("suppliers.expiringDocs", { count: r.attention.expiring })}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {r.deliveries}
                        {r.rejection.percent !== null ? (
                          <span
                            className={
                              r.rejection.red
                                ? "text-danger block text-xs font-bold"
                                : "text-muted-foreground block text-xs"
                            }
                          >
                            {t("suppliers.rejectedShare", {
                              rejected: r.rejected,
                              percent: r.rejection.percent,
                            })}
                          </span>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableScroll>
          ) : (
            <div className="p-4 sm:p-6">
              <EmptyState
                icon={Truck}
                title={rows.length ? t("suppliers.noneFiltered") : t("suppliers.none")}
                body={rows.length ? undefined : t("suppliers.noneBody")}
              />
            </div>
          )}
        </CardContent>
      </Card>

      <SetupNote access={setup} about="suppliers" />
      {setup.allowed ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("suppliers.addHeading")}</CardTitle>
            <CardDescription>{t("suppliers.addDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <SupplierDetailsForm orgSlug={ws.organisation.slug} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
