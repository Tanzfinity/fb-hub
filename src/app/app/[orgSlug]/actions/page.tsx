import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { Suspense } from "react";
import { PageHeader } from "@/components/app-shell/page-header";
import { TabCountsFromPage } from "@/components/app-shell/tab-counts-from-page";
import Link from "@/components/ui/link";
import { getActionItems, ManagedActionList } from "@/components/action-centre/action-list";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { HeroCard } from "@/components/ui/hero-card";
import { SectionHeading } from "@/components/ui/section-heading";
import { LIST_ICON_TONE, ListRow, ListRows } from "@/components/ui/list-row";
import { queueFigures } from "@/core/hero-figures";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace } from "@/core/tenancy";
import { formatDateTime, formatLongDate } from "@/core/time";
import { resolveCorrectiveAction } from "@/modules/daily-operations/actions";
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
import { navAreaOf, parseNavArea } from "../areas/_areas/plan";

/** Filter chips in the section-tab pill style: the chosen one navy with white text (Option A). */
function chipClass(active: boolean) {
  return cn(
    "flex h-11 items-center rounded-full px-4 text-sm whitespace-nowrap transition-colors sm:h-10",
    active
      ? "bg-ink text-ink-foreground font-bold"
      : "bg-surface-muted text-foreground hover:bg-neutral-tint font-medium",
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
  const [t, tg] = await Promise.all([
    getTranslations("actionCentre"),
    getTranslations("app.nav.groups"),
  ]);
  const canResolve = can(ws, "actions.resolve");
  const manage = can(ws, "actions.manage");
  const canSettings = can(ws, "org.manage");

  const all = sp.scope === "all";
  const area: ActionArea | null = isActionArea(sp.area) ? sp.area : null;
  const mine = sp.owner === "me";
  // From an area dashboard's "View all": only that area's items (owner, 11/12/2026).
  const nav = parseNavArea(sp.nav);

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
  const filtered = filterActionItems(items ?? [], {
    locationId,
    area,
    ownerId: mine ? ws.user.id : null,
  });
  const inNav = (i: { kind: string }) => !nav || navAreaOf(i.kind) === nav;
  const openItems = filtered.open.filter(inNav);
  const snoozed = filtered.snoozed.filter(inNav);
  // The hero counts everything open at this property scope, whatever area or owner is chosen.
  const hero = queueFigures(
    filterActionItems(items ?? [], { locationId, area: null, ownerId: null }).open,
    (i) => i.severity === 1,
  );
  const heroTarget = hero.firstUrgent ?? hero.first;
  const href = (over: Record<string, string | null>) => {
    const q = new URLSearchParams();
    const next = {
      scope: all ? "all" : null,
      area,
      owner: mine ? "me" : null,
      nav,
      ...over,
    };
    for (const [k, v] of Object.entries(next)) if (v) q.set(k, v);
    const qs = q.toString();
    return `/app/${orgSlug}/actions${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={null}>
        <TabCountsFromPage ws={ws} />
      </Suspense>
      <PageHeader
        kicker={[formatLongDate(new Date()), current?.name].filter(Boolean).join(" · ")}
        title={t("title")}
        description={t("description")}
      />

      {loadFailed ? null : (
        <HeroCard
          title={t("hero.title")}
          value={hero.count}
          pill={
            hero.urgent
              ? { label: t("hero.urgent", { count: hero.urgent }), tone: "danger" }
              : undefined
          }
          zeroNote={t("hero.none")}
          href={heroTarget ? `/app/${orgSlug}${heroTarget.link}` : "#needs-attention"}
          linkLabel={heroTarget ? t("hero.linkFirst") : t("hero.linkList")}
        />
      )}
      <section
        id="needs-attention"
        aria-labelledby="needs-attention-title"
        className="flex scroll-mt-24 flex-col gap-4"
      >
        <SectionHeading
          id="needs-attention-title"
          title={t("needsAttention")}
          description={manage ? t("manageHint") : undefined}
        />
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
          {nav ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className={chipClass(true)}>{tg(nav)}</span>
              <Link
                href={href({ nav: null })}
                className="text-primary text-sm font-semibold hover:underline"
              >
                {t("filters.clearArea")}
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
      </section>

      {snoozed.length ? (
        <section aria-labelledby="snoozed-title" className="flex flex-col gap-3">
          <SectionHeading
            id="snoozed-title"
            title={t("snoozedTitle", { count: snoozed.length })}
            description={t("snoozedDescription")}
          />
          <ManagedActionList
            ws={ws}
            items={snoozed}
            manage={manage}
            assignees={assignees}
            meId={ws.user.id}
          />
        </section>
      ) : null}

      <section
        id="corrective-actions"
        aria-labelledby="corrective-title"
        className="flex scroll-mt-24 flex-col gap-3"
      >
        <SectionHeading
          id="corrective-title"
          title={t("correctiveTitle")}
          description={t("correctiveDescription")}
        />
        {!open?.length ? (
          <EmptyState icon={AlertTriangle} title={t("noOpenCorrective")} />
        ) : (
          <ListRows>
            {open.map((ca) => (
              <li key={ca.id} className="flex gap-3 px-4 py-3">
                <span
                  className={cn(
                    "inline-flex size-9 shrink-0 items-center justify-center rounded-full [&_svg]:size-4",
                    LIST_ICON_TONE.danger,
                  )}
                >
                  <AlertTriangle aria-hidden />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-bold break-words">{ca.title}</p>
                    <Badge tone="danger">{t("open")}</Badge>
                  </div>
                  <p className="text-muted-foreground text-[13px]">
                    {[
                      ca.location_id ? site.get(ca.location_id) : null,
                      formatDateTime(ca.created_at),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {ca.details ? (
                    <p className="max-w-[70ch] text-sm break-words">{ca.details}</p>
                  ) : null}
                  {canResolve ? (
                    <ActionForm action={resolveCorrectiveAction} className="mt-2">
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
              </li>
            ))}
          </ListRows>
        )}
      </section>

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
        <section aria-labelledby="resolved-title" className="flex flex-col gap-3">
          <SectionHeading id="resolved-title" title={t("recentlyResolved")} />
          <ListRows>
            {resolved.map((ca) => (
              <ListRow
                key={ca.id}
                icon={CheckCircle2}
                fullTitle
                title={ca.title}
                meta={[ca.resolution, formatDateTime(ca.resolved_at)].filter(Boolean).join(" · ")}
              />
            ))}
          </ListRows>
        </section>
      ) : null}
    </div>
  );
}
