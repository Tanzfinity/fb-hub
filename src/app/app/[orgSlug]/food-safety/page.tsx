import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { OtherPropertyLine } from "@/components/other-property-line";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { firstUnchecked, outOfRange } from "@/core/hero-figures";
import { FoodSafetyTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ListRows } from "@/components/ui/list-row";
import { ActionRow, BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import {
  formatDateTime,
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

/** Equipment at the current property: today's readings, and the last week's behind their tab. */
export default async function TemperaturesPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/food-safety">) {
  const { orgSlug } = await params;
  const recent = (await searchParams).tab === "recent";
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "food_safety");
  const t = await getTranslations("foodSafety");
  const { current } = await getCurrentProperty(ws);
  const canRecord = can(ws, "food_safety.record");
  const base = `/app/${ws.organisation.slug}`;
  const limitWords = {
    range: t.raw("limits.range") as string,
    below: t.raw("limits.below") as string,
    above: t.raw("limits.above") as string,
  };

  const header = (
    <>
      <PageHeader title={t("temperatures.title")} description={t("temperatures.description")} />
      <FoodSafetyTabs ws={ws} />
    </>
  );
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        {header}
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
  const here = `${base}/food-safety`;

  return (
    <div className="flex flex-col gap-6">
      {header}
      {canRecord ? <OfflineSync userId={ws.user.id} /> : null}
      <p className="text-muted-foreground text-sm">{t("disclaimer")}</p>
      {!recent && !equipmentError && !equipment?.length ? (
        <OtherPropertyLine ws={ws} what="equipment" />
      ) : null}
      <LinkTabs
        label={t("temperatures.title")}
        tabs={[
          { href: here, label: t("temperatures.todayTitle"), active: !recent },
          { href: `${here}?tab=recent`, label: t("temperatures.recentTitle"), active: recent },
        ]}
      />

      {recent ? (
        <TintBox
          id="recent"
          heading="h2"
          tone="mauve"
          title={t("temperatures.recentTitle")}
          description={t("temperatures.recentDescription")}
          count={logsError ? undefined : (logs ?? []).length}
        >
          {logsError ? (
            <BoxBody>
              <Alert tone="danger">{t("loadFailed")}</Alert>
            </BoxBody>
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
            <EmptyState title={t("temperatures.noRecent")} />
          )}
        </TintBox>
      ) : equipmentError ? (
        <Alert tone="danger">{t("loadFailed")}</Alert>
      ) : (
        <>
          {logsError ? <Alert tone="danger">{t("loadFailed")}</Alert> : null}
          {outCount ? (
            <Link
              href={`${here}?tab=recent`}
              className="inline-flex min-h-11 items-center self-start font-bold text-(--danger-text) hover:underline"
            >
              {t("temperatures.outOfRangeWeek", { count: outCount })}
            </Link>
          ) : null}
          <ListRows
            title={t("temperatures.todayTitle")}
            count={
              !equipment?.length || logsError
                ? undefined
                : unchecked.count
                  ? t("temperatures.notChecked", {
                      count: unchecked.count,
                      total: equipment.length,
                    })
                  : t("temperatures.hero.allChecked")
            }
            description={
              unchecked.firstId && !logsError ? (
                <a
                  href={`#equipment-${unchecked.firstId}`}
                  className="text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline"
                >
                  {t("temperatures.hero.link")}
                </a>
              ) : undefined
            }
          >
            {(equipment ?? []).length ? (
              (equipment ?? []).map((e) => {
                const last = lastToday.get(e.id);
                return (
                  <li key={e.id} id={`equipment-${e.id}`} className="scroll-mt-24">
                    <ActionRow
                      title={e.name}
                      meta={
                        <>
                          <p>
                            {t(`kinds.${e.kind}`)} · {t("limits.label")}:{" "}
                            {describeLimits(e.min_c, e.max_c, limitWords)}
                          </p>
                          <p>
                            {last
                              ? t("temperatures.lastToday", {
                                  reading: formatCelsius(last.reading_c),
                                  time: isoToLondonLocal(last.recorded_at).slice(11, 16),
                                })
                              : logsError
                                ? t("temperatures.readingsFailed")
                                : t("temperatures.noneToday")}
                          </p>
                        </>
                      }
                      word={
                        last
                          ? last.in_range
                            ? t("temperatures.inRange")
                            : t("temperatures.outOfRange")
                          : undefined
                      }
                      alert={last ? !last.in_range : false}
                    >
                      {canRecord ? (
                        <TemperatureForm
                          orgSlug={ws.organisation.slug}
                          orgId={ws.organisation.id}
                          userId={ws.user.id}
                          equipment={{ id: e.id, name: e.name, min_c: e.min_c, max_c: e.max_c }}
                        />
                      ) : null}
                    </ActionRow>
                  </li>
                );
              })
            ) : (
              <EmptyState
                title={t("temperatures.noEquipment")}
                action={
                  canAdd ? (
                    <Button asChild variant="secondary">
                      <Link href={`${base}/food-safety/equipment`}>
                        {t("equipment.addHeading")}
                      </Link>
                    </Button>
                  ) : undefined
                }
              />
            )}
          </ListRows>
        </>
      )}
    </div>
  );
}
