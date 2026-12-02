import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Input, Label } from "@/components/ui/form-controls";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { listTeam } from "@/core/people";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import { saveRotaPerson } from "@/modules/rota/actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("rota.people");
  return { title: t("title") };
}

/** Working Time settings per person: signed 48-hour opt-out and contracted hours. */
export default async function RotaPeoplePage({ params }: PageProps<"/app/[orgSlug]/rota/people">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "rota");
  if (!can(ws, "rota.manage")) notFound();
  const t = await getTranslations("rota.people");
  const tr = await getTranslations("rota");
  const supabase = await createClient();
  const [team, { current }, { data: settings }] = await Promise.all([
    listTeam(ws),
    getCurrentProperty(ws),
    supabase
      .from("rota_people")
      .select("membership_id, wtr_opt_out, opt_out_signed_on, contracted_hours, leave_days")
      .eq("organisation_id", ws.organisation.id),
  ]);
  const byId = new Map((settings ?? []).map((s) => [s.membership_id, s]));
  const people = team
    .filter((m) => !current || m.locationIds.includes(current.id))
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
  const slug = ws.organisation.slug;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        eyebrow={current ? `${ws.organisation.name} · ${current.name}` : ws.organisation.name}
        title={t("title")}
        description={t("description")}
        back={{ href: `/app/${slug}/rota`, label: tr("backToRota") }}
      />
      <Alert tone="info">{t("explainer")}</Alert>
      {people.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t("empty")}</p>
      ) : (
        people.map((p) => {
          const s = byId.get(p.membershipId);
          return (
            <Card key={p.membershipId}>
              <CardHeader>
                <CardTitle className="text-base">{p.name}</CardTitle>
                <CardDescription>{p.roleName}</CardDescription>
              </CardHeader>
              <CardContent>
                <ActionForm
                  action={saveRotaPerson}
                  className="grid gap-4 sm:grid-cols-4 sm:items-end"
                >
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="membershipId" value={p.membershipId} />
                  <CheckboxTile
                    name="optOut"
                    value="on"
                    label={t("optOut")}
                    defaultChecked={s?.wtr_opt_out ?? false}
                  />
                  <div className="flex flex-col gap-2">
                    <Label htmlFor={`signed-${p.membershipId}`}>{t("signedOn")}</Label>
                    <Input
                      id={`signed-${p.membershipId}`}
                      name="signedOn"
                      type="date"
                      defaultValue={s?.opt_out_signed_on ?? ""}
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor={`hours-${p.membershipId}`}>{t("contractedHours")}</Label>
                    <Input
                      id={`hours-${p.membershipId}`}
                      name="contractedHours"
                      type="number"
                      min={0}
                      max={80}
                      step={0.5}
                      defaultValue={s?.contracted_hours ?? ""}
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor={`leave-${p.membershipId}`}>{t("leaveDays")}</Label>
                    <Input
                      id={`leave-${p.membershipId}`}
                      name="leaveDays"
                      type="number"
                      min={0}
                      max={60}
                      step={0.5}
                      placeholder={t("leaveDaysDefault")}
                      defaultValue={s?.leave_days ?? ""}
                    />
                  </div>
                  <SubmitButton size="md" className="sm:col-span-4 sm:justify-self-start">
                    {t("save")}
                  </SubmitButton>
                </ActionForm>
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}
