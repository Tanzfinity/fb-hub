import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { MapPin } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace } from "@/core/tenancy";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("app.settings");
  return { title: t("title") };
}

export default async function SettingsPage({ params }: PageProps<"/app/[orgSlug]/settings">) {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  if (
    !can(workspace, "org.manage") &&
    !can(workspace, "people.view") &&
    !can(workspace, "modules.manage")
  ) {
    notFound();
  }

  const t = await getTranslations("app.settings");
  const tc = await getTranslations("common");
  const tb = await getTranslations("businessTypes");
  const tm = await getTranslations("moduleCategories");

  const supabase = await createClient();
  const org = workspace.organisation;
  const [{ data: locations }, { data: modules }, { count: memberCount }] = await Promise.all([
    supabase
      .from("locations")
      .select("id, name, town, postcode")
      .eq("organisation_id", org.id)
      .is("archived_at", null)
      .order("name"),
    supabase.from("modules").select("key, name, description, category, status").order("sort_order"),
    supabase
      .from("memberships")
      .select("id", { count: "exact", head: true })
      .eq("organisation_id", org.id),
  ]);

  const details: [string, string][] = [
    [t("name"), org.name],
    [t("address"), `/app/${org.slug}`],
    [
      t("businessTypes"),
      org.business_types.length ? org.business_types.map((b) => tb(b as never)).join(", ") : "—",
    ],
    [t("timezone"), org.timezone],
    [t("currency"), org.currency === "GBP" ? "GBP (£)" : org.currency],
    [t("yourRole"), workspace.role.name],
  ];

  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-display text-3xl font-semibold tracking-tight">{t("title")}</h1>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("organisation")}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-[auto_1fr]">
              {details.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground text-sm">{label}</dt>
                  <dd className="-mt-3 text-sm font-medium sm:mt-0">{value}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>{t("locations")}</CardTitle>
            </CardHeader>
            <CardContent>
              {locations && locations.length > 0 ? (
                <ul className="divide-border flex flex-col divide-y">
                  {locations.map((loc) => (
                    <li key={loc.id} className="flex items-center gap-3 py-3 text-sm">
                      <MapPin className="text-muted-foreground size-4" aria-hidden />
                      <span className="font-medium">{loc.name}</span>
                      {loc.town ? <span className="text-muted-foreground">{loc.town}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={MapPin} title={t("noLocations")} />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("people")}</CardTitle>
              <CardDescription>{t("members", { count: memberCount ?? 0 })}</CardDescription>
            </CardHeader>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("modules")}</CardTitle>
          <CardDescription>{t("modulesIntro")}</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(modules ?? []).map((m) => (
              <li key={m.key} className="border-border flex flex-col gap-2 rounded-md border p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium">{m.name}</p>
                  {workspace.enabledModules.has(m.key as never) ? (
                    <Badge tone="success">{t("enabled")}</Badge>
                  ) : m.status === "coming_soon" ? (
                    <Badge>{tc("comingSoon")}</Badge>
                  ) : null}
                </div>
                <p className="text-muted-foreground text-sm">{m.description}</p>
                <p className="text-muted-foreground mt-auto text-xs">{tm(m.category as never)}</p>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
