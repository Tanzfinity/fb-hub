import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { AdminPageHeader } from "@/app/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { Button } from "@/components/ui/button";
import { formatDate, formatDateTime } from "@/core/time";
import { requireAdmin } from "../guard";
import { TableScroll } from "@/components/ui/table-scroll";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHead,
} from "@/components/ui/data-table";
import { loaded } from "@/lib/supabase/loaded";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("platformAdmin");
  return { title: t("businesses.title"), robots: { index: false, follow: false } };
}

const SHOW = ["all", "active", "suspended", "demo", "archived"] as const;

/** Every business using Taventra Hub: metadata and counts only, never their operational data. */
export default async function AdminBusinessesPage({
  searchParams,
}: PageProps<"/admin/businesses">) {
  const sp = await searchParams;
  const supabase = await requireAdmin("/admin/businesses");
  const t = await getTranslations("platformAdmin");
  const q = typeof sp.q === "string" ? sp.q.trim().toLowerCase().slice(0, 80) : "";
  const show = SHOW.find((s) => s === sp.show) ?? "all";
  const { data } = await loaded(supabase.rpc("admin_businesses"));
  const rows = (data ?? []).filter((b) => {
    if (show === "active" && (b.suspended_at || b.archived_at || b.is_demo)) return false;
    if (show === "suspended" && !b.suspended_at) return false;
    if (show === "demo" && !b.is_demo) return false;
    if (show === "archived" && !b.archived_at) return false;
    if (show === "all" && b.archived_at) return false;
    if (!q) return true;
    return [b.name, b.slug, b.owner_email ?? ""].some((v) => v.toLowerCase().includes(q));
  });

  return (
    <>
      <AdminPageHeader title={t("businesses.title")} description={t("businesses.description")} />
      <form method="get" className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-56 flex-1 flex-col gap-1">
          <Label htmlFor="biz-q">{t("businesses.search")}</Label>
          <Input id="biz-q" name="q" defaultValue={q} placeholder={t("businesses.searchHint")} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="biz-show">{t("businesses.show")}</Label>
          <Select id="biz-show" name="show" defaultValue={show} className="w-44">
            {SHOW.map((s) => (
              <option key={s} value={s}>
                {t(`businesses.filters.${s}`)}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" variant="secondary">
          {t("businesses.apply")}
        </Button>
      </form>
      <p className="text-muted-foreground text-sm">
        {t("businesses.count", { count: rows.length })}
      </p>
      <Card>
        <CardContent className="p-0">
          <TableScroll>
            <Table className="min-w-[760px]">
              <caption className="sr-only">{t("businesses.title")}</caption>
              <TableHeader>
                <tr>
                  <TableHead className="font-semibold">{t("businesses.cols.business")}</TableHead>
                  <TableHead className="font-semibold">{t("businesses.cols.owner")}</TableHead>
                  <TableHead className="text-right font-semibold">
                    {t("businesses.cols.properties")}
                  </TableHead>
                  <TableHead className="text-right font-semibold">
                    {t("businesses.cols.people")}
                  </TableHead>
                  <TableHead className="text-right font-semibold">
                    {t("businesses.cols.modules")}
                  </TableHead>
                  <TableHead className="font-semibold">{t("businesses.cols.joined")}</TableHead>
                  <TableHead className="font-semibold">{t("businesses.cols.lastActive")}</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {rows.map((b) => (
                  <TableRow key={b.id} className="align-top">
                    <TableRowHead className="font-normal">
                      <Link
                        href={`/admin/businesses/${b.id}`}
                        className="font-semibold hover:underline"
                      >
                        {b.name}
                      </Link>
                      <span className="mt-1 flex flex-wrap gap-1">
                        {b.suspended_at ? (
                          <Badge tone="danger">{t("badges.suspended")}</Badge>
                        ) : null}
                        {b.is_demo ? <Badge tone="info">{t("badges.demo")}</Badge> : null}
                        {b.archived_at ? (
                          <Badge tone="neutral">{t("badges.archived")}</Badge>
                        ) : null}
                      </span>
                    </TableRowHead>
                    <TableCell>{b.owner_email ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{b.properties}</TableCell>
                    <TableCell className="text-right tabular-nums">{b.members}</TableCell>
                    <TableCell className="text-right tabular-nums">{b.modules.length}</TableCell>
                    <TableCell className="whitespace-nowrap">{formatDate(b.created_at)}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {b.last_activity ? formatDateTime(b.last_activity) : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {rows.length === 0 ? (
              <p className="text-muted-foreground p-4 text-sm">{t("businesses.none")}</p>
            ) : null}
          </TableScroll>
        </CardContent>
      </Card>
    </>
  );
}
