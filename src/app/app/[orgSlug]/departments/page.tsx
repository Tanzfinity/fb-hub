import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Network } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { canManageDepartmentPage, canOpenDepartment } from "@/core/department-access";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("departmentPage");
  return { title: t("indexTitle") };
}

const TONES = ["peach", "mauve", "cream"] as const;

/** The departments this person can open, by property; the ones they run are marked. */
export default async function DepartmentsPage({ params }: PageProps<"/app/[orgSlug]/departments">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  const supabase = await createClient();
  const [t, tk, { properties }, { data, error }] = await Promise.all([
    getTranslations("departmentPage"),
    getTranslations("departmentKinds"),
    getCurrentProperty(ws),
    supabase
      .from("departments")
      .select("id, name, kind, location_id, archived_at")
      .eq("organisation_id", ws.organisation.id)
      .is("archived_at", null)
      .order("name")
      .order("id")
      .limit(500),
  ]);
  const depts = (data ?? []).filter((d) => canOpenDepartment(ws, d));
  const base = `/app/${ws.organisation.slug}`;
  const groups = [
    ...properties.map((p) => ({
      key: p.id,
      name: p.name,
      items: depts.filter((d) => d.location_id === p.id),
    })),
    { key: "all", name: t("wholeBusiness"), items: depts.filter((d) => d.location_id === null) },
  ].filter((g) => g.items.length > 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("indexTitle")} description={t("indexIntro")} />
      {error ? <Alert tone="warning">{t("cardFailed")}</Alert> : null}
      {!error && groups.length === 0 ? (
        can(ws, "locations.access_all") && can(ws, "locations.manage") ? (
          <EmptyState
            icon={Network}
            title={t("noneTitle")}
            body={t("noneYou")}
            action={
              <Button asChild>
                <Link href={`${base}/settings/locations`}>{t("openProperties")}</Link>
              </Button>
            }
          />
        ) : (
          <EmptyState icon={Network} title={t("noneTitle")} body={t("noneBody")} />
        )
      ) : null}
      {groups.map((g, i) => (
        <ListRows key={g.key} title={g.name} count={g.items.length} tone={TONES[i % TONES.length]}>
          {g.items.map((d) => (
            <ListRow
              key={d.id}
              href={`${base}/departments/${d.id}`}
              title={d.name}
              meta={tk.has(d.kind as never) ? tk(d.kind as never) : tk("other")}
              status={
                canManageDepartmentPage(ws, d.id)
                  ? { label: t("youRunThis"), tone: "neutral" }
                  : undefined
              }
              fullTitle
            />
          ))}
        </ListRows>
      ))}
    </div>
  );
}
