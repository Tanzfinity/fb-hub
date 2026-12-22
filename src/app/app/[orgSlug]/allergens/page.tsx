import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { ChevronRight, Search, UtensilsCrossed } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { AllergenTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Input, Label } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/server";
import { fetchAll, fetchInChunks } from "@/lib/supabase/fetch-all";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatLongDate } from "@/core/time";
import { matchesSearch, parseApprovedAllergens } from "@/modules/allergens/format";
import { ApprovedSummary } from "@/modules/allergens/components/approved-summary";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("allergens");
  return { title: t("title") };
}

/** Staff allergen lookup: approved dish information only, with the "always check" rule. */
export default async function AllergenLookupPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/allergens">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 80) : "";
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "allergens");
  const t = await getTranslations("allergens");
  const base = `/app/${ws.organisation.slug}/allergens`;
  const manager = can(ws, "allergens.manage") || can(ws, "allergens.approve");
  // Owners and admins appoint the Head Chef but cannot change allergen information.
  const canAppoint = !manager && can(ws, "allergens.assign");

  const supabase = await createClient();
  const { data: recipes, error: recipesError } = await fetchAll((from, to) =>
    supabase
      .from("allergen_recipes")
      .select("id, name, category, approved_version_id, review_since")
      .eq("organisation_id", ws.organisation.id)
      .eq("is_sub_recipe", false)
      .is("archived_at", null)
      .not("approved_version_id", "is", null)
      .order("name")
      .order("id")
      .range(from, to),
  );
  const versionIds = (recipes ?? []).map((r) => r.approved_version_id!);
  const [{ data: versions, error: versionsError }, { data: acks }] = await Promise.all([
    fetchInChunks(versionIds, 200, (chunk) =>
      supabase
        .from("allergen_dish_versions")
        .select("id, version_no, allergens, approved_at, approved_by, approved_by_name")
        .in("id", chunk),
    ),
    fetchInChunks(versionIds, 200, (chunk) =>
      supabase
        .from("allergen_acknowledgements")
        .select("version_id")
        .eq("user_id", ws.user.id)
        .in("version_id", chunk),
    ),
  ]);
  const versionById = new Map((versions ?? []).map((v) => [v.id, v]));
  // An approved dish whose version did not come back was not read: say so, never drop it silently.
  const failed =
    Boolean(recipesError || versionsError) || versionIds.some((id) => !versionById.has(id));
  const read = new Set((acks ?? []).map((a) => a.version_id));

  const dishes = (recipes ?? []).filter(
    (r) => versionById.has(r.approved_version_id!) && matchesSearch(q, r.name, r.category),
  );
  const groups = new Map<string, typeof dishes>();
  for (const d of dishes) {
    const key = d.category?.trim() || t("uncategorised");
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  const toRead = (recipes ?? []).filter((r) => {
    const v = versionById.get(r.approved_version_id!);
    return v && v.version_no > 1 && v.approved_by !== ws.user.id && !read.has(v.id);
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={formatLongDate(new Date())}
        title={t("title")}
        description={t("lookup.description")}
      />
      <AllergenTabs ws={ws} />

      <Alert tone="warning" title={t("checkTitle")}>
        {t("checkBody")}
      </Alert>

      {canAppoint ? (
        <Alert tone="info" title={t("lookup.readOnlyTitle")}>
          {t("lookup.readOnlyBody")}{" "}
          <Link
            href={`/app/${ws.organisation.slug}/settings/people`}
            className="font-medium underline"
          >
            {t("lookup.appointLink")}
          </Link>
        </Alert>
      ) : null}

      {toRead.length > 0 ? (
        <Alert tone="info" title={t("lookup.changedTitle", { count: toRead.length })}>
          {t("lookup.changedBody")}
        </Alert>
      ) : null}

      <form method="get" className="flex flex-col gap-2 sm:max-w-md" role="search">
        <Label htmlFor="allergen-search">{t("lookup.search")}</Label>
        <div className="flex gap-2">
          <Input
            id="allergen-search"
            name="q"
            type="search"
            defaultValue={q}
            placeholder={t("lookup.searchPlaceholder")}
            maxLength={80}
          />
          <Button type="submit" variant="secondary">
            <Search aria-hidden />
            {t("lookup.searchButton")}
          </Button>
        </div>
      </form>

      {failed ? <Alert tone="danger">{t("loadFailed")}</Alert> : null}

      {groups.size === 0 ? (
        failed ? null : (
          <Card>
            <EmptyState
              icon={UtensilsCrossed}
              title={q ? t("lookup.noMatch") : t("lookup.empty")}
              body={q ? undefined : manager ? t("lookup.emptyManager") : t("lookup.emptyStaff")}
              action={
                manager && !q ? (
                  <Button asChild variant="secondary">
                    <Link href={`${base}/dishes`}>{t("lookup.goToDishes")}</Link>
                  </Button>
                ) : undefined
              }
            />
          </Card>
        )
      ) : (
        [...groups.entries()].map(([group, items]) => (
          <section key={group} className="flex flex-col gap-3">
            <h2 className="eyebrow">{group}</h2>
            <Card>
              <CardContent className="pt-3 sm:pt-3">
                <ul className="divide-border flex flex-col divide-y">
                  {items.map((d) => {
                    const v = versionById.get(d.approved_version_id!);
                    if (!v) return null;
                    const unread = toRead.some((r) => r.id === d.id);
                    return (
                      <li key={d.id}>
                        <Link
                          href={`${base}/dishes/${d.id}`}
                          className="hover:bg-surface-muted -mx-3 flex items-start gap-3 rounded-md px-3 py-3"
                        >
                          <span className="flex min-w-0 flex-1 flex-col gap-1">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold">{d.name}</span>
                              {d.review_since ? (
                                <Badge tone="warning">{t("status.needsReview")}</Badge>
                              ) : null}
                              {unread ? <Badge tone="info">{t("lookup.changed")}</Badge> : null}
                            </span>
                            <ApprovedSummary
                              allergens={parseApprovedAllergens(v.allergens)}
                              compact
                            />
                            <span className="text-muted-foreground text-xs">
                              {t("approvedBy", {
                                name: v.approved_by_name || t("someone"),
                                date: formatDate(v.approved_at),
                                number: v.version_no,
                              })}
                            </span>
                          </span>
                          <ChevronRight
                            className="text-muted-foreground mt-1 size-4 shrink-0"
                            aria-hidden
                          />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
          </section>
        ))
      )}
    </div>
  );
}
