import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { listTeam } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { londonToday } from "@/core/time";
import { reportAccident } from "@/modules/hr/accidents/actions";
import { AccidentFields } from "@/modules/hr/accidents/components/accident-fields";
import { IssueForm } from "@/modules/incidents/components/issue-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("incidents");
  return { title: t("report") };
}

export default async function ReportIssuePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/issues/new">) {
  const { orgSlug } = await params;
  const { kind } = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "incidents");
  if (!can(ws, "incidents.report")) notFound();
  const t = await getTranslations("incidents");
  const supabase = await createClient();
  const [{ current, properties }, { data: departments }, { data: pages }, team] = await Promise.all(
    [
      getCurrentProperty(ws),
      loaded(
        supabase
          .from("departments")
          .select("id, name, location_id")
          .eq("organisation_id", ws.organisation.id)
          .is("archived_at", null)
          .order("name"),
      ),
      // Speak up and the accident record, when the business has switched them on.
      loaded(supabase.rpc("hr_my_pages", { p_org: ws.organisation.id })),
      listTeam(ws),
    ],
  );
  const hr = pages as { speak_up_on: boolean; accidents_on: boolean } | null;

  return (
    <div className="flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${ws.organisation.slug}/issues`, label: t("title") }}
        title={t("report")}
        description={t("reportDescription")}
      />
      <Alert tone="info" live={false} title={t("notPeople.title")}>
        {hr?.speak_up_on
          ? t.rich("notPeople.bodySpeakUp", {
              a: (c) => (
                <Link
                  href={`/app/${ws.organisation.slug}/me/speak-up`}
                  className="font-semibold underline underline-offset-4"
                >
                  {c}
                </Link>
              ),
            })
          : t("notPeople.body")}
      </Alert>
      {!properties.length ? (
        <Alert tone="info">{t("noLocations")}</Alert>
      ) : (
        <IssueForm
          orgSlug={ws.organisation.slug}
          orgId={ws.organisation.id}
          userId={ws.user.id}
          locations={properties.map(({ id, name }) => ({ id, name }))}
          departments={departments ?? []}
          defaultLocationId={current?.id ?? null}
          defaultKind={
            kind === "food_safety" || kind === "accident" ? (kind as "accident") : undefined
          }
          accident={
            hr?.accidents_on
              ? {
                  action: reportAccident,
                  fields: (
                    <AccidentFields
                      today={londonToday()}
                      colleagues={team.map((m) => ({
                        userId: m.userId,
                        name: m.name,
                        role: m.roleName,
                      }))}
                    />
                  ),
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
