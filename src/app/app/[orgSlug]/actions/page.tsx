import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionList } from "@/components/action-centre/action-list";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { Field, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { resolveCorrectiveAction } from "@/modules/daily-operations/actions";
import { WorkflowTabs } from "@/components/app-shell/section-tabs";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("actionCentre");
  return { title: t("title") };
}

export default async function ActionCentrePage({ params }: PageProps<"/app/[orgSlug]/actions">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("actionCentre");
  const canResolve = can(ws, "actions.resolve");

  const supabase = await createClient();
  const [{ data: open }, { data: resolved }, { data: locations }] = await Promise.all([
    supabase
      .from("corrective_actions")
      .select("id, title, details, location_id, created_at")
      .eq("organisation_id", ws.organisation.id)
      .eq("status", "open")
      .order("created_at", { ascending: false }),
    supabase
      .from("corrective_actions")
      .select("id, title, resolution, resolved_at, location_id")
      .eq("organisation_id", ws.organisation.id)
      .eq("status", "resolved")
      .order("resolved_at", { ascending: false })
      .limit(10),
    supabase.from("locations").select("id, name").eq("organisation_id", ws.organisation.id),
  ]);
  const site = new Map((locations ?? []).map((l) => [l.id, l.name]));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={ws.organisation.name}
        title={t("title")}
        description={t("description")}
      />
      <WorkflowTabs ws={ws} />

      <Card>
        <CardHeader>
          <CardTitle>{t("needsAttention")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ActionList ws={ws} />
        </CardContent>
      </Card>

      <Card id="corrective-actions">
        <CardHeader>
          <CardTitle>{t("correctiveTitle")}</CardTitle>
          <CardDescription>{t("correctiveDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {!open?.length ? (
            <EmptyState icon={AlertTriangle} title={t("noOpenCorrective")} />
          ) : (
            open.map((ca) => (
              <div
                key={ca.id}
                className="border-border border-l-danger rounded-md border border-l-4 p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold">{ca.title}</p>
                  <Badge tone="danger">{t("open")}</Badge>
                </div>
                <p className="text-muted-foreground mt-1 text-sm">
                  {[ca.location_id ? site.get(ca.location_id) : null, formatDateTime(ca.created_at)]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {ca.details ? <p className="mt-2 text-sm">{ca.details}</p> : null}
                {canResolve ? (
                  <ActionForm action={resolveCorrectiveAction} className="mt-3">
                    <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
                    <input type="hidden" name="actionId" value={ca.id} />
                    <Field
                      id={`res-${ca.id}`}
                      label={t("resolutionLabel")}
                      hint={t("resolutionHint")}
                    >
                      <Textarea
                        name="resolution"
                        required
                        minLength={3}
                        maxLength={2000}
                        className="min-h-20"
                      />
                    </Field>
                    <SubmitButton size="md" className="self-start">
                      {t("resolve")}
                    </SubmitButton>
                  </ActionForm>
                ) : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {resolved?.length ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("recentlyResolved")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-border flex flex-col divide-y">
              {resolved.map((ca) => (
                <li key={ca.id} className="py-3 text-sm">
                  <p className="font-medium">{ca.title}</p>
                  <p className="text-muted-foreground">
                    {ca.resolution} · {formatDateTime(ca.resolved_at)}
                  </p>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
