import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { AdminPageHeader } from "@/app/admin/admin-page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/core/time";
import { cn } from "@/lib/utils";
import { requireAdmin } from "./guard";
import { loaded } from "@/lib/supabase/loaded";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("platformAdmin");
  return { title: t("overview.title"), robots: { index: false, follow: false } };
}

type Overview = {
  businesses: number;
  demos: number;
  suspended: number;
  new_this_month: number;
  active_this_week: number;
  people: number;
  requests_waiting: number;
  demos_to_delete: number;
};

/** Platform admin overview: headline numbers and recent admin actions. */
export default async function AdminOverviewPage() {
  const supabase = await requireAdmin("/admin");
  const t = await getTranslations("platformAdmin");
  const [{ data: overview }, { data: activity }] = await Promise.all([
    loaded(supabase.rpc("admin_overview")),
    loaded(supabase.rpc("admin_activity", { p_limit: 20 })),
  ]);
  const o = (overview ?? {}) as Partial<Overview>;
  const stats: [keyof Overview, string?][] = [
    ["businesses", "/admin/businesses"],
    ["active_this_week"],
    ["new_this_month"],
    ["people"],
    ["suspended", "/admin/businesses?show=suspended"],
    ["demos", "/admin/demos"],
    ["requests_waiting", "/admin/access"],
    ["demos_to_delete", "/admin/demos#demos-ended"],
  ];
  return (
    <>
      <AdminPageHeader title={t("overview.title")} description={t("overview.description")} />
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map(([key, href]) => {
          const label = t(`overview.stats.${key}`);
          return (
            <div
              key={key}
              className={cn(
                "bg-surface shadow-card relative rounded-(--radius-box) border border-(--card-edge) p-4",
                href && "hover:bg-surface-muted",
              )}
            >
              <dt className="text-muted-foreground text-xs font-medium">
                {/* The link covers the whole box; a list of terms may hold only boxes and terms. */}
                {href ? (
                  <Link href={href} className="after:absolute after:inset-0">
                    {label}
                  </Link>
                ) : (
                  label
                )}
              </dt>
              <dd className="text-3xl font-bold tabular-nums">{o[key] ?? 0}</dd>
            </div>
          );
        })}
      </dl>
      <Card>
        <CardHeader>
          <CardTitle>{t("overview.activity")}</CardTitle>
        </CardHeader>
        <CardContent>
          {!activity?.length ? (
            <p className="text-muted-foreground text-sm">{t("overview.noActivity")}</p>
          ) : (
            <ul className="divide-border flex flex-col divide-y text-sm">
              {activity.map((a, i) => (
                <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
                  <span className="font-medium">
                    {t(`actions.${a.action.replace(".", "_")}` as never)}
                  </span>
                  <span>
                    {a.organisation_name ??
                      (a.detail as { business?: string })?.business ??
                      (a.detail as { email?: string })?.email ??
                      ""}
                    {(a.detail as { module?: string })?.module
                      ? ` · ${(a.detail as { module?: string }).module}`
                      : ""}
                    {(a.detail as { reason?: string })?.reason
                      ? ` · ${(a.detail as { reason?: string }).reason}`
                      : ""}
                  </span>
                  <span className="text-muted-foreground ml-auto text-xs">
                    {formatDateTime(a.occurred_at)}
                    {a.admin_email ? ` · ${a.admin_email}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
