import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ChevronRight, Luggage, Plus } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { HousekeepingTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Input, Label, Select } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { getCurrentProperty } from "@/core/properties";
import { departmentCover } from "@/core/department-kind";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, formatLongDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { housekeepingAccess } from "@/modules/housekeeping/access";
import { loadLostItems, loadRoomChoices } from "@/modules/housekeeping/data";
import {
  LOST_STATUSES,
  isPastKeeping,
  lostStatusTone,
  parseLostFilters,
  type LostStatus,
} from "@/modules/housekeeping/lost";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("housekeeping.lost");
  return { title: t("title") };
}

/** Lost property at the current property, held items first by default (spec §10, Q3). */
export default async function LostPropertyPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/housekeeping/lost">) {
  const { orgSlug } = await params;
  const signedIn = await getWorkspace(orgSlug);
  requireModule(signedIn, "housekeeping");
  const t = await getTranslations("housekeeping");
  const base = `/app/${signedIn.organisation.slug}/housekeeping/lost`;
  const filters = parseLostFilters(await searchParams);

  const [{ current }, cover] = await Promise.all([
    getCurrentProperty(signedIn),
    departmentCover(signedIn),
  ]);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader kicker={formatLongDate(new Date())} title={t("lost.title")} />
        <EmptyState icon={Luggage} title={t("noProperty")} />
      </div>
    );
  }
  const { ws } = housekeepingAccess(signedIn, cover, current.id);
  const canLog =
    can(ws, "housekeeping.clean") ||
    can(ws, "housekeeping.inspect") ||
    can(ws, "housekeeping.manage");
  const supabase = await createClient();
  const [list, rooms] = await Promise.all([
    loadLostItems(ws, supabase, current.id, filters),
    loadRoomChoices(ws, supabase, current.id),
  ]);
  const roomNumber = new Map(rooms.map((r) => [r.id, r.number]));
  const today = londonToday();
  const place = (roomId: string | null) =>
    roomId
      ? roomNumber.has(roomId)
        ? t("roomTitle", { number: roomNumber.get(roomId)! })
        : t("lost.aRoom")
      : t("lost.publicArea");
  const filtered =
    filters.status !== "held" || filters.roomId || filters.from || filters.to || filters.q;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date())} · ${current.name}`}
        title={t("lost.title")}
        description={t("lost.intro")}
        actions={
          canLog ? (
            <Button asChild variant="accent">
              <Link href={`${base}/new`}>
                <Plus aria-hidden />
                {t("lost.logItem")}
              </Link>
            </Button>
          ) : undefined
        }
      />
      <HousekeepingTabs ws={ws} />

      <form
        method="get"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5"
        aria-label={t("lost.filtersLabel")}
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="lf-status">{t("lost.status")}</Label>
          <Select id="lf-status" name="status" defaultValue={filters.status}>
            {LOST_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`lost.statuses.${s}`)}
              </option>
            ))}
            <option value="all">{t("lost.allStatuses")}</option>
          </Select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="lf-room">{t("lost.room")}</Label>
          <Select id="lf-room" name="room" defaultValue={filters.roomId ?? ""}>
            <option value="">{t("lost.anyRoom")}</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {t("roomTitle", { number: r.number })}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="lf-from">{t("lost.from")}</Label>
          <Input id="lf-from" name="from" type="date" defaultValue={filters.from ?? ""} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="lf-to">{t("lost.to")}</Label>
          <Input id="lf-to" name="to" type="date" defaultValue={filters.to ?? ""} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="lf-q">{t("lost.search")}</Label>
          <Input id="lf-q" name="q" type="search" maxLength={100} defaultValue={filters.q} />
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-5">
          <Button type="submit" variant="secondary" size="md">
            {t("lost.applyFilters")}
          </Button>
          {filtered ? (
            <Button asChild variant="ghost" size="md">
              <Link href={base}>{t("lost.clearFilters")}</Link>
            </Button>
          ) : null}
        </div>
      </form>

      {list.failed ? <Alert tone="danger">{t("lost.loadFailed")}</Alert> : null}
      {list.items.length === 0 ? (
        <EmptyState
          icon={Luggage}
          title={filtered ? t("lost.noneFiltered") : t("lost.none")}
          body={t("lost.noneBody")}
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-border divide-y" aria-label={t("lost.title")}>
              {list.items.map((item) => {
                const status = item.status as LostStatus;
                const past = status === "held" && isPastKeeping(item.dispose_after, today);
                return (
                  <li key={item.id}>
                    <Link
                      href={`${base}/${item.id}`}
                      className="hover:bg-surface-muted flex items-center gap-3 px-4 py-3 sm:px-6"
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="font-semibold break-words">{item.description}</span>
                        <span className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={lostStatusTone(status)}>
                            {t(`lost.statuses.${status}`)}
                          </Badge>
                          {past ? <Badge tone="danger">{t("lost.pastDate")}</Badge> : null}
                          <Badge>
                            {t(`lost.categories.${item.category}` as "lost.categories.other")}
                          </Badge>
                        </span>
                        <span className="text-muted-foreground text-xs">
                          {[
                            place(item.room_id),
                            t("lost.foundOn", { when: formatDateTime(item.found_at) }),
                            item.storage_location
                              ? t("lost.keptInValue", { place: item.storage_location })
                              : null,
                            status === "held"
                              ? t("lost.keepUntil", { date: formatDate(item.dispose_after) })
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </div>
                      <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}
      {list.more ? <p className="text-muted-foreground text-sm">{t("lost.more")}</p> : null}
      <p className="text-muted-foreground text-xs">{t("lost.disclaimer")}</p>
    </div>
  );
}
