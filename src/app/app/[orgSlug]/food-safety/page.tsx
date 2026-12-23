import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { Thermometer } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { HeroCard } from "@/components/ui/hero-card";
import { GlassPanel } from "@/components/ui/glass-panel";
import { GlassRow, GlassRows } from "@/components/ui/glass-row";
import { SeeMoreLink } from "@/components/ui/see-more-link";
import { firstUnchecked, outOfRange } from "@/core/hero-figures";
import { FoodSafetyTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import {
  formatDateTime,
  formatLongDate,
  isoDateDaysAgo,
  isoToLondonLocal,
  londonLocalToIso,
  londonToday,
} from "@/core/time";
import { TemperatureForm } from "@/modules/food-safety/components/temperature-form";
import { OfflineSync } from "@/modules/food-safety/components/offline-sync";
import { PhotoLink } from "@/modules/food-safety/components/photo-link";
import { loadNamesResult, signPhotos } from "@/modules/food-safety/data";
import { describeLimits, formatCelsius } from "@/modules/food-safety/format";
import { setupAccess } from "@/modules/food-safety/setup";
import { TableScroll } from "@/components/ui/table-scroll";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/data-table";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("foodSafety");
  return { title: t("temperatures.title") };
}

/** Equipment at the current property: quick logging and the last week's readings. */
export default async function TemperaturesPage({
  params,
}: PageProps<"/app/[orgSlug]/food-safety">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "food_safety");
  const t = await getTranslations("foodSafety");
  const { current } = await getCurrentProperty(ws);
  const canRecord = can(ws, "food_safety.record");
  const base = `/app/${ws.organisation.slug}`;
  const limitWords = {
    range: t("limits.range"),
    below: t("limits.below"),
    above: t("limits.above"),
  };

  const header = (visual?: React.ReactNode) => (
    <>
      <PageHeader
        kicker={[formatLongDate(new Date()), current?.name].filter(Boolean).join(" · ")}
        eyebrow={t("title")}
        title={t("temperatures.title")}
        description={t("temperatures.description")}
        visual={visual}
      />
      <FoodSafetyTabs ws={ws} />
    </>
  );
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        {header()}
        <Alert tone="info">{t("noProperty")}</Alert>
      </div>
    );
  }

  const supabase = await createClient();
  const [{ data: equipment, error: equipmentError }, { data: logs, error: logsError }] =
    await Promise.all([
      supabase
        .from("fs_equipment")
        .select("id, name, kind, min_c, max_c")
        .eq("organisation_id", ws.organisation.id)
        .eq("location_id", current.id)
        .is("archived_at", null)
        .order("name"),
      supabase
        .from("fs_temperature_logs")
        .select(
          "id, equipment_id, reading_c, in_range, action_taken, recorded_by, recorded_at, photo_path",
        )
        .eq("organisation_id", ws.organisation.id)
        .eq("location_id", current.id)
        .gte("recorded_at", londonLocalToIso(`${isoDateDaysAgo(7)}T00:00`)!)
        .order("recorded_at", { ascending: false })
        .limit(100),
    ]);
  const [{ names, failed: namesFailed }, photos] = await Promise.all([
    loadNamesResult(
      supabase,
      (logs ?? []).map((l) => l.recorded_by),
    ),
    signPhotos(
      supabase,
      (logs ?? []).map((l) => l.photo_path),
    ),
  ]);
  // Only the empty state offers to add equipment, so only then is it worth asking.
  const canAdd = !equipment?.length && (await setupAccess(ws, current.id)).allowed;
  const today = londonToday();
  const nameOf = new Map((equipment ?? []).map((e) => [e.id, e.name]));
  const equipmentName = (id: string) =>
    nameOf.get(id) ?? (equipmentError ? t("notLoaded") : t("archivedEquipment"));
  const signedBy = (id: string | null | undefined) =>
    names.get(id ?? "") ?? (id && namesFailed ? t("notLoaded") : "");
  const lastToday = new Map<string, NonNullable<typeof logs>[number]>();
  for (const l of logs ?? []) {
    if (!lastToday.has(l.equipment_id) && isoToLondonLocal(l.recorded_at).startsWith(today))
      lastToday.set(l.equipment_id, l);
  }
  const unchecked = firstUnchecked(equipment ?? [], new Set(lastToday.keys()));
  const outCount = outOfRange(logs ?? []);
  // The header's clear-glass panel: the three latest readings (plan 2026-12-13, L6).
  const latest = (logs ?? []).slice(0, 3);
  const panel = (
    <GlassPanel
      kicker={t("latestKicker")}
      title={t("latestTitle")}
      count={logsError ? undefined : (logs ?? []).length}
      footer={<SeeMoreLink href="#recent" total={(logs ?? []).length} shown={latest.length} />}
    >
      {logsError ? (
        <p className="text-sm">{t("loadFailed")}</p>
      ) : latest.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t("temperatures.noRecent")}</p>
      ) : (
        <GlassRows>
          {latest.map((l) => (
            <GlassRow
              key={l.id}
              href="#recent"
              icon={Thermometer}
              title={equipmentName(l.equipment_id)}
              meta={[formatDateTime(l.recorded_at), signedBy(l.recorded_by)]
                .filter(Boolean)
                .join(" · ")}
              status={{
                label: formatCelsius(l.reading_c),
                tone: l.in_range ? "success" : "danger",
              }}
            />
          ))}
        </GlassRows>
      )}
    </GlassPanel>
  );

  return (
    <div className="flex flex-col gap-6">
      {header(panel)}
      {canRecord ? <OfflineSync userId={ws.user.id} /> : null}
      <p className="text-muted-foreground text-sm">{t("disclaimer")}</p>

      {(equipment ?? []).length && !logsError ? (
        <HeroCard
          title={t("temperatures.hero.title")}
          period={t("temperatures.hero.period")}
          value={unchecked.count}
          unit={t("temperatures.hero.of", { total: (equipment ?? []).length })}
          pill={
            outCount
              ? { label: t("temperatures.hero.outOfRange", { count: outCount }), tone: "danger" }
              : undefined
          }
          note={outCount ? t("temperatures.hero.outOfRangeNote") : undefined}
          zeroNote={outCount ? undefined : t("temperatures.hero.allChecked")}
          href={unchecked.firstId ? `#equipment-${unchecked.firstId}` : "#recent"}
          linkLabel={
            unchecked.firstId ? t("temperatures.hero.link") : t("temperatures.hero.linkRecent")
          }
        />
      ) : null}

      {equipmentError ? (
        <Alert tone="danger">{t("loadFailed")}</Alert>
      ) : (equipment ?? []).length ? (
        <div className="grid gap-4 md:grid-cols-2">
          {(equipment ?? []).map((e) => {
            const last = lastToday.get(e.id);
            return (
              <Card key={e.id} id={`equipment-${e.id}`} className="scroll-mt-24">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Thermometer className="text-accent-text size-5" aria-hidden />
                    {e.name}
                  </CardTitle>
                  <CardDescription>
                    {t(`kinds.${e.kind}`)} · {t("limits.label")}:{" "}
                    {describeLimits(e.min_c, e.max_c, limitWords)}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  {last ? (
                    <p className="text-sm">
                      {t("temperatures.lastToday", {
                        reading: formatCelsius(last.reading_c),
                        time: isoToLondonLocal(last.recorded_at).slice(11, 16),
                      })}{" "}
                      <Badge tone={last.in_range ? "success" : "danger"}>
                        {last.in_range ? t("temperatures.inRange") : t("temperatures.outOfRange")}
                      </Badge>
                    </p>
                  ) : (
                    <p className="text-muted-foreground text-sm">
                      {logsError ? t("temperatures.readingsFailed") : t("temperatures.noneToday")}
                    </p>
                  )}
                  {canRecord ? (
                    <TemperatureForm
                      orgSlug={ws.organisation.slug}
                      orgId={ws.organisation.id}
                      userId={ws.user.id}
                      equipment={{ id: e.id, name: e.name, min_c: e.min_c, max_c: e.max_c }}
                    />
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card>
          <CardContent>
            <EmptyState
              icon={Thermometer}
              title={t("temperatures.noEquipment")}
              action={
                canAdd ? (
                  <Button asChild variant="secondary">
                    <Link href={`${base}/food-safety/equipment`}>{t("equipment.addHeading")}</Link>
                  </Button>
                ) : undefined
              }
            />
          </CardContent>
        </Card>
      )}

      <Card id="recent" className="scroll-mt-24">
        <CardHeader>
          <CardTitle>{t("temperatures.recentTitle")}</CardTitle>
          <CardDescription>{t("temperatures.recentDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          {logsError ? (
            <Alert tone="danger">{t("loadFailed")}</Alert>
          ) : (logs ?? []).length ? (
            <TableScroll>
              <Table>
                <TableHeader>
                  <tr>
                    <TableHead>{t("columns.when")}</TableHead>
                    <TableHead>{t("columns.equipment")}</TableHead>
                    <TableHead>{t("columns.reading")}</TableHead>
                    <TableHead>{t("columns.by")}</TableHead>
                    <TableHead>{t("columns.action")}</TableHead>
                  </tr>
                </TableHeader>
                <TableBody>
                  {(logs ?? []).map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="whitespace-nowrap tabular-nums">
                        {formatDateTime(l.recorded_at)}
                      </TableCell>
                      <TableCell>{equipmentName(l.equipment_id)}</TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">
                        {formatCelsius(l.reading_c)}{" "}
                        {l.in_range ? null : (
                          <Badge tone="danger">{t("temperatures.outOfRange")}</Badge>
                        )}
                      </TableCell>
                      <TableCell>{signedBy(l.recorded_by)}</TableCell>
                      <TableCell>
                        <span className="flex flex-col gap-1">
                          {l.action_taken ?? ""}
                          <PhotoLink
                            url={l.photo_path ? photos.get(l.photo_path) : undefined}
                            label={t("photo.view")}
                            missing={l.photo_path ? t("photo.notLoaded") : undefined}
                          />
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableScroll>
          ) : (
            <p className="text-muted-foreground text-sm">{t("temperatures.noRecent")}</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
