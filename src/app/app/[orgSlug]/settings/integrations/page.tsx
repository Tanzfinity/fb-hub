import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { listMyProperties } from "@/core/properties";
import { ConnectionCard } from "@/modules/pms/components/connection-card";
import { getConnections } from "@/modules/pms/queries";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.nav");
  return { title: t("integrations") };
}

/** Settings → Integrations: the hotel system (Hotel PMS) connection for each property. */
export default async function IntegrationsPage({
  params,
}: PageProps<"/app/[orgSlug]/settings/integrations">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "pms");
  requirePermission(ws, "pms.manage");
  const t = await getTranslations("pms");
  const [properties, connections] = await Promise.all([
    listMyProperties(ws),
    getConnections(ws.organisation.id),
  ]);
  const byLocation = new Map(connections.map((c) => [c.location_id, c]));
  const slug = ws.organisation.slug;
  const canSetPassword = ws.user.aal === "aal2";
  // The shared two-step prompt, shown in the password's place until this session has passed it.
  const mfa = canSetPassword ? null : (
    <MfaRequired
      next={`/app/${slug}/settings/integrations`}
      title={t("form.mfaTitle")}
      hints={{ verify: t("form.mfaVerifyHint"), setup: t("form.mfaSetupHint") }}
    />
  );

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{t("sectionTitle")}</CardTitle>
          <CardDescription>{t("pageHint")}</CardDescription>
        </CardHeader>
      </Card>
      {properties.length === 0 ? (
        <p className="text-muted-foreground">{t("noProperties")}</p>
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {properties.map((p) => (
            <li key={p.id} className="min-w-0">
              <ConnectionCard
                orgSlug={slug}
                property={{ id: p.id, name: p.name }}
                connection={byLocation.get(p.id) ?? null}
                canSetPassword={canSetPassword}
                mfa={mfa}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
