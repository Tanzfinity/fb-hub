import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowLeft, UserX } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { formatDate } from "@/core/time";
import { can, getWorkspace } from "@/core/tenancy";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.people");
  return { title: t("deletedTitle") };
}

/**
 * People deleted from the business. A copy of their details is kept for
 * 10 years from the day they were deleted, then removed automatically.
 */
export default async function DeletedPeoplePage({
  params,
}: PageProps<"/app/[orgSlug]/settings/people/deleted">) {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  if (!can(workspace, "people.manage")) notFound();
  const t = await getTranslations("settings.people");
  const tc = await getTranslations("common");
  const supabase = await createClient();
  const orgId = workspace.organisation.id;

  const { data, error } = await fetchAll((from, to) =>
    supabase
      .from("deleted_members")
      .select(
        "id, full_name, email, role_name, properties, joined_at, deleted_at, deleted_by_name, reason, retain_until, restored_at",
      )
      .eq("organisation_id", orgId)
      .order("deleted_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
  const rows = data ?? [];

  return (
    <div className="flex flex-col gap-6">
      <Link
        href={`/app/${workspace.organisation.slug}/settings/people`}
        className="text-primary flex items-center gap-1 text-sm font-semibold hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t("backToPeople")}
      </Link>
      <Card>
        <CardHeader>
          <CardTitle>{t("deletedTitle")}</CardTitle>
          <CardDescription>{t("deletedDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          {error ? (
            <Alert tone="danger">{t("deletedLoadFailed")}</Alert>
          ) : rows.length === 0 ? (
            <EmptyState icon={UserX} title={t("deletedEmpty")} />
          ) : (
            <ul className="divide-border flex flex-col divide-y">
              {rows.map((r) => (
                <li key={r.id} className="flex flex-col gap-1 py-3">
                  <span className="flex flex-wrap items-center gap-2 font-medium">
                    {r.full_name}
                    {r.role_name ? <Badge tone="info">{r.role_name}</Badge> : null}
                    {r.restored_at ? (
                      <Badge tone="success">
                        {t("deletedRestored", { date: formatDate(r.restored_at) })}
                      </Badge>
                    ) : null}
                  </span>
                  <span className="text-muted-foreground text-sm">
                    {[r.email, r.properties.join(", ")].filter(Boolean).join(" · ")}
                  </span>
                  <span className="text-sm">
                    {t("deletedOn", {
                      date: formatDate(r.deleted_at),
                      by: r.deleted_by_name ?? tc("unnamedColleague"),
                    })}
                    {r.joined_at
                      ? ` · ${t("deletedJoined", { date: formatDate(r.joined_at) })}`
                      : ""}
                  </span>
                  {r.reason ? (
                    <span className="text-muted-foreground text-sm">
                      {t("deletedReason", { reason: r.reason })}
                    </span>
                  ) : null}
                  <span className="text-muted-foreground text-sm">
                    {t("deletedKeptUntil", { date: formatDate(r.retain_until) })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
