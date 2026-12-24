import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { Alert, EmptyState } from "@/components/ui/feedback";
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
      <PageHeader
        back={{
          href: `/app/${workspace.organisation.slug}/settings/people`,
          label: t("backToPeople"),
        }}
        title={t("deletedTitle")}
        description={t("deletedDescription")}
      />
      {error ? (
        <Alert tone="danger">{t("deletedLoadFailed")}</Alert>
      ) : (
        <ListRows title={t("deletedTitle")} count={rows.length}>
          {rows.length === 0 ? (
            <EmptyState title={t("deletedEmpty")} />
          ) : (
            rows.map((r) => (
              <ListRow
                key={r.id}
                title={r.full_name}
                fullTitle
                meta={
                  <>
                    {[
                      r.role_name,
                      r.email,
                      r.properties.join(", "),
                      r.joined_at ? t("deletedJoined", { date: formatDate(r.joined_at) }) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    <br />
                    {[
                      t("deletedOn", {
                        date: formatDate(r.deleted_at),
                        by: r.deleted_by_name ?? tc("unnamedColleague"),
                      }),
                      r.reason ? t("deletedReason", { reason: r.reason }) : null,
                      t("deletedKeptUntil", { date: formatDate(r.retain_until) }),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </>
                }
                status={
                  r.restored_at
                    ? {
                        label: t("deletedRestored", { date: formatDate(r.restored_at) }),
                        tone: "success",
                      }
                    : undefined
                }
              />
            ))
          )}
        </ListRows>
      )}
    </div>
  );
}
