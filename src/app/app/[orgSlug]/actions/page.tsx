import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import Link from "@/components/ui/link";
import { getActionItems, ManagedActionList } from "@/components/action-centre/action-list";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { resolveCorrectiveAction } from "@/modules/daily-operations/actions";
import { WorkflowTabs } from "@/components/app-shell/section-tabs";
import { getCurrentProperty } from "@/core/properties";
import {
  ACTION_AREAS,
  countByArea,
  filterActionItems,
  isActionArea,
  type ActionArea,
} from "@/core/action-centre";
import { saveActionSettings } from "@/core/action-centre-actions";
import { cn } from "@/lib/utils";

function chipClass(active: boolean) {
  return cn(
    "rounded-full border px-3 py-1.5 text-sm font-semibold",
    active
      ? "border-primary bg-primary text-primary-foreground"
      : "border-border bg-surface text-foreground hover:bg-surface-muted",
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("actionCentre");
  return { title: t("title") };
}

export default async function ActionCentrePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/actions">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("actionCentre");
  const canResolve = can(ws, "actions.resolve");
  const manage = can(ws, "actions.manage");
  const canSettings = can(ws, "org.manage");

  const all = sp.scope === "all";
  const area: ActionArea | null = isActionArea(sp.area) ? sp.area : null;
  const mine = sp.owner === "me";

  const supabase = await createClient();
  const { current, properties } = await getCurrentProperty(ws);
  const locationId = !all && properties.length > 1 ? (current?.id ?? null) : null;
  const [items, assignees, settings, { data: open }, { data: resolved }, { data: locations }] =
    await Promise.all([
      getActionItems(ws),
      manage
        ? supabase
            .rpc("action_assignees", { p_org: ws.organisation.id, p_location: locationId })
            .then((r) => r.data ?? [])
        : Promise.resolve([]),
      canSettings
        ? supabase
            .from("action_settings")
            .select("raise_after_hours, alert_after_hours, alerts_on")
            .eq("organisation_id", ws.organisation.id)
            .maybeSingle()
            .then((r) => r.data)
        : Promise.resolve(null),
      supabase
        .from("corrective_actions")
        .select("id, title, details, location_id, created_at")
        .eq("organisation_id", ws.organisation.id)
        .eq("status", "open")
        // The selected property, as for the action items above.
        .or(locationId ? `location_id.is.null,location_id.eq.${locationId}` : "id.not.is.null")
        .order("created_at", { ascending: false }),
      supabase
        .from("corrective_actions")
        .select("id, title, resolution, resolved_at, location_id")
        .eq("organisation_id", ws.organisation.id)
        .eq("status", "resolved")
        .or(locationId ? `location_id.is.null,location_id.eq.${locationId}` : "id.not.is.null")
        .order("resolved_at", { ascending: false })
        .limit(10),
      supabase.from("locations").select("id, name").eq("organisation_id", ws.organisation.id),
    ]);
  const site = new Map((locations ?? []).map((l) => [l.id, l.name]));

  const loadFailed = items === null;
  const inScope = (items ?? []).filter(
    (i) => !locationId || !i.location_id || i.location_id === locationId,
  );
  const counts = countByArea(inScope);
  const { open: openItems, snoozed } = filterActionItems(items ?? [], {
    locationId,
    area,
    ownerId: mine ? ws.user.id : null,
  });
  const href = (over: Record<string, string | null>) => {
    const q = new URLSearchParams();
    const next = { scope: all ? "all" : null, area, owner: mine ? "me" : null, ...over };
    for (const [k, v] of Object.entries(next)) if (v) q.set(k, v);
    const qs = q.toString();
    return `/app/${orgSlug}/actions${qs ? `?${qs}` : ""}`;
  };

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
          {manage ? <CardDescription>{t("manageHint")}</CardDescription> : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <nav aria-label={t("filters.label")} className="flex flex-col gap-2">
            {properties.length > 1 ? (
              <div className="flex flex-wrap gap-2">
                <Link
                  href={href({ scope: null })}
                  className={chipClass(!all)}
                  aria-current={!all ? "true" : undefined}
                >
                  {current?.name ?? t("filters.thisProperty")}
                </Link>
                <Link
                  href={href({ scope: "all" })}
                  className={chipClass(all)}
                  aria-current={all ? "true" : undefined}
                >
                  {t("filters.allProperties")}
                </Link>
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Link
                href={href({ area: null })}
                className={chipClass(!area)}
                aria-current={!area ? "true" : undefined}
              >
                {t("filters.everything")}
              </Link>
              {ACTION_AREAS.map((a) => (
                <Link
                  key={a}
                  href={href({ area: a })}
                  className={chipClass(area === a)}
                  aria-current={area === a ? "true" : undefined}
                >
                  {t(`areas.${a}`)} ({counts[a]})
                </Link>
              ))}
              {manage ? (
                <Link
                  href={href({ owner: mine ? null : "me" })}
                  className={chipClass(mine)}
                  aria-current={mine ? "true" : undefined}
                >
                  {t("filters.givenToMe")}
                </Link>
              ) : null}
            </div>
          </nav>
          {loadFailed ? (
            <Alert tone="warning">{t("loadFailed")}</Alert>
          ) : (
            <ManagedActionList
              ws={ws}
              items={openItems}
              manage={manage}
              assignees={assignees}
              meId={ws.user.id}
              emptyTitle={area || mine ? t("emptyFiltered") : undefined}
            />
          )}
        </CardContent>
      </Card>

      {snoozed.length ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("snoozedTitle", { count: snoozed.length })}</CardTitle>
            <CardDescription>{t("snoozedDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ManagedActionList
              ws={ws}
              items={snoozed}
              manage={manage}
              assignees={assignees}
              meId={ws.user.id}
            />
          </CardContent>
        </Card>
      ) : null}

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

      {canSettings ? (
        <Card id="escalation">
          <CardHeader>
            <CardTitle>{t("settings.title")}</CardTitle>
            <CardDescription>{t("settings.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={saveActionSettings} className="max-w-md">
              <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
              <Field id="raise" label={t("settings.raise")} hint={t("settings.raiseHint")}>
                <Input
                  name="raise"
                  type="number"
                  min={1}
                  max={168}
                  required
                  defaultValue={settings?.raise_after_hours ?? 4}
                />
              </Field>
              <Field id="alert" label={t("settings.alert")} hint={t("settings.alertHint")}>
                <Input
                  name="alert"
                  type="number"
                  min={1}
                  max={168}
                  required
                  defaultValue={settings?.alert_after_hours ?? 2}
                />
              </Field>
              <CheckboxTile
                name="alertsOn"
                value="on"
                label={t("settings.alertsOn")}
                hint={t("settings.alertsOnHint")}
                defaultChecked={settings?.alerts_on ?? true}
              />
              <SubmitButton size="md" className="self-start">
                {t("settings.save")}
              </SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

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
