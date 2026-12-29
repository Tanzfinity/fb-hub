import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { PageHeader } from "@/components/app-shell/page-header";
import { NeedsFromPage } from "@/components/app-shell/needs-from-page";
import Link from "@/components/ui/link";
import { getActionItems, ManagedActionList } from "@/components/action-centre/action-list";
import { Button } from "@/components/ui/button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { TintBox } from "@/components/ui/tint-box";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Label, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { AutoSubmitSelect } from "@/components/forms/auto-submit-select";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { can, getWorkspace } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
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
import { navAreaOf, parseNavArea } from "../areas/_areas/plan";

const TABS = ["open", "snoozed", "corrective", "resolved"] as const;
type Tab = (typeof TABS)[number];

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
  const [t, tg, tc] = await Promise.all([
    getTranslations("actionCentre"),
    getTranslations("app.nav.groups"),
    getTranslations("common"),
  ]);
  const canResolve = can(ws, "actions.resolve");
  const manage = can(ws, "actions.manage");
  const canSettings = can(ws, "org.manage");

  const all = sp.scope === "all";
  const area: ActionArea | null = isActionArea(sp.area) ? sp.area : null;
  const mine = sp.owner === "me";
  // From an area dashboard's "View all": only that area's items (owner, 11/12/2026).
  const nav = parseNavArea(sp.nav);
  const tab: Tab = TABS.includes(sp.tab as Tab) ? (sp.tab as Tab) : "open";
  const settingsOpen = canSettings && sp.settings === "1";

  const supabase = await createClient();
  const { current, properties } = await getCurrentProperty(ws);
  const locationId = !all && properties.length > 1 ? (current?.id ?? null) : null;
  const [items, assignees, settings, { data: open }, { data: resolved }, { data: locations }] =
    await Promise.all([
      getActionItems(ws),
      manage
        ? loaded(
            supabase.rpc("action_assignees", { p_org: ws.organisation.id, p_location: locationId }),
          ).then((r) => r.data ?? [])
        : Promise.resolve([]),
      canSettings
        ? loaded(
            supabase
              .from("action_settings")
              .select("raise_after_hours, alert_after_hours, alerts_on")
              .eq("organisation_id", ws.organisation.id)
              .maybeSingle(),
          ).then((r) => r.data)
        : Promise.resolve(null),
      loaded(
        supabase
          .from("corrective_actions")
          .select("id, title, details, location_id, created_at")
          .eq("organisation_id", ws.organisation.id)
          .eq("status", "open")
          // The selected property, as for the action items above.
          .or(locationId ? `location_id.is.null,location_id.eq.${locationId}` : "id.not.is.null")
          .order("created_at", { ascending: false }),
      ),
      loaded(
        supabase
          .from("corrective_actions")
          .select("id, title, resolution, resolved_at, location_id")
          .eq("organisation_id", ws.organisation.id)
          .eq("status", "resolved")
          .or(locationId ? `location_id.is.null,location_id.eq.${locationId}` : "id.not.is.null")
          .order("resolved_at", { ascending: false })
          .limit(10),
      ),
      loaded(
        supabase.from("locations").select("id, name").eq("organisation_id", ws.organisation.id),
      ),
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
  const urgent = openItems.filter((i) => i.severity === 1).length;
  const href = (over: Record<string, string | null>) => {
    const q = new URLSearchParams();
    const next = {
      scope: all ? "all" : null,
      area,
      owner: mine ? "me" : null,
      nav,
      tab: tab === "open" ? null : tab,
      ...over,
    };
    for (const [k, v] of Object.entries(next)) if (v) q.set(k, v);
    const qs = q.toString();
    return `/app/${orgSlug}/actions${qs ? `?${qs}` : ""}`;
  };

  const onItems = tab === "open" || tab === "snoozed";
  const tabCounts: Record<Tab, number | null> = {
    open: loadFailed ? null : openItems.length,
    snoozed: loadFailed ? null : snoozed.length,
    corrective: open?.length ?? null,
    resolved: null,
  };

  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={null}>
        <NeedsFromPage ws={ws} />
      </Suspense>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          canSettings && !settingsOpen ? (
            <Button asChild variant="secondary">
              <Link href={`${href({ settings: "1" })}#escalation`}>{t("settings.open")}</Link>
            </Button>
          ) : undefined
        }
      />

      {settingsOpen ? (
        <TintBox
          heading="h2"
          id="escalation"
          title={t("settings.title")}
          description={t("settings.description")}
          tone="mauve"
          className="scroll-mt-24"
        >
          <div className="border-border border-t px-5 pt-4 pb-5">
            <ActionForm action={saveActionSettings} className="grid gap-4 sm:grid-cols-2">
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
                className="sm:col-span-2"
              />
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <SubmitButton>{t("settings.save")}</SubmitButton>
                <Button asChild variant="secondary">
                  <Link href={href({})}>{tc("cancel")}</Link>
                </Button>
              </div>
            </ActionForm>
          </div>
        </TintBox>
      ) : null}

      <LinkTabs
        label={t("tabs.label")}
        tabs={TABS.map((id) => ({
          href: href({ tab: id === "open" ? null : id }),
          active: id === tab,
          label: tabCounts[id] === null ? t(`tabs.${id}`) : `${t(`tabs.${id}`)} ${tabCounts[id]}`,
        }))}
      />

      {/* One line of filters. The property applies to every tab, the others to action items. */}
      {properties.length > 1 || onItems ? (
        <form
          method="get"
          aria-label={t("filters.label")}
          className="flex flex-wrap items-end gap-x-4 gap-y-3"
        >
          {tab === "open" ? null : <input type="hidden" name="tab" value={tab} />}
          {nav ? <input type="hidden" name="nav" value={nav} /> : null}
          {onItems ? null : (
            <>
              {area ? <input type="hidden" name="area" value={area} /> : null}
              {mine ? <input type="hidden" name="owner" value="me" /> : null}
            </>
          )}
          {properties.length > 1 ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ac-scope">{t("filters.property")}</Label>
              <AutoSubmitSelect id="ac-scope" name="scope" defaultValue={all ? "all" : ""}>
                <option value="">{current?.name ?? t("filters.thisProperty")}</option>
                <option value="all">{t("filters.allProperties")}</option>
              </AutoSubmitSelect>
            </div>
          ) : null}
          {onItems ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ac-area">{t("filters.type")}</Label>
              <AutoSubmitSelect id="ac-area" name="area" defaultValue={area ?? ""}>
                <option value="">{t("filters.everything")}</option>
                {ACTION_AREAS.map((a) => (
                  <option key={a} value={a}>
                    {loadFailed ? t(`areas.${a}`) : `${t(`areas.${a}`)} (${counts[a]})`}
                  </option>
                ))}
              </AutoSubmitSelect>
            </div>
          ) : null}
          {onItems && manage ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ac-owner">{t("filters.owner")}</Label>
              <AutoSubmitSelect id="ac-owner" name="owner" defaultValue={mine ? "me" : ""}>
                <option value="">{t("filters.anyone")}</option>
                <option value="me">{t("filters.givenToMe")}</option>
              </AutoSubmitSelect>
            </div>
          ) : null}
          <noscript>
            <Button type="submit" variant="secondary">
              {t("filters.show")}
            </Button>
          </noscript>
          {onItems && nav ? (
            <p className="flex min-h-11 items-center gap-3">
              <span className="font-bold">{tg(nav)}</span>
              <Link
                href={href({ nav: null })}
                className="text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline"
              >
                {t("filters.clearArea")}
              </Link>
            </p>
          ) : null}
        </form>
      ) : null}

      {onItems && loadFailed ? <Alert tone="warning">{t("loadFailed")}</Alert> : null}

      {tab === "open" && !loadFailed ? (
        <ManagedActionList
          ws={ws}
          id="needs-attention"
          title={t("needsAttention")}
          count={
            urgent ? `${openItems.length}, ${t("urgent", { count: urgent })}` : openItems.length
          }
          description={manage ? t("manageHint") : undefined}
          items={openItems}
          manage={manage}
          assignees={assignees}
          meId={ws.user.id}
          emptyTitle={area || mine || nav ? t("emptyFiltered") : undefined}
        />
      ) : null}

      {tab === "snoozed" && !loadFailed ? (
        <ManagedActionList
          ws={ws}
          title={t("tabs.snoozed")}
          count={snoozed.length}
          description={t("snoozedDescription")}
          items={snoozed}
          manage={manage}
          assignees={assignees}
          meId={ws.user.id}
          emptyTitle={area || mine || nav ? t("emptyFiltered") : t("snoozedEmpty")}
        />
      ) : null}

      {tab === "corrective" ? (
        <ListRows
          id="corrective-actions"
          title={t("correctiveTitle")}
          count={open?.length}
          description={t("correctiveDescription")}
        >
          {!open?.length ? (
            <EmptyState title={t("noOpenCorrective")} />
          ) : (
            open.map((ca) => (
              <li key={ca.id} className="flex flex-col gap-1 px-5 py-3">
                <div className="flex items-start gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold break-words">{ca.title}</p>
                    <p className="text-muted-foreground text-[15px]">
                      {[
                        ca.location_id ? site.get(ca.location_id) : null,
                        formatDateTime(ca.created_at),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {ca.details ? <p className="max-w-[70ch] break-words">{ca.details}</p> : null}
                  </div>
                  <span className="font-bold text-(--danger-text)">{t("open")}</span>
                </div>
                {canResolve ? (
                  <details>
                    <summary className="text-accent-text inline-flex min-h-11 cursor-pointer items-center font-semibold hover:underline">
                      {t("resolutionLabel")}
                      <span className="sr-only"> {ca.title}</span>
                    </summary>
                    <ActionForm action={resolveCorrectiveAction} className="max-w-2xl pt-1 pb-2">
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
                      <SubmitButton className="self-start">{t("resolve")}</SubmitButton>
                    </ActionForm>
                  </details>
                ) : null}
              </li>
            ))
          )}
        </ListRows>
      ) : null}

      {tab === "resolved" ? (
        <ListRows title={t("recentlyResolved")} count={resolved?.length}>
          {!resolved?.length ? (
            <EmptyState title={t("resolvedEmpty")} />
          ) : (
            resolved.map((ca) => (
              <ListRow
                key={ca.id}
                fullTitle
                title={ca.title}
                meta={[ca.resolution, formatDateTime(ca.resolved_at)].filter(Boolean).join(" · ")}
              />
            ))
          )}
        </ListRows>
      ) : null}
    </div>
  );
}
