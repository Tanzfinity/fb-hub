import type { Metadata } from "next";
import { formatLongDate } from "@/core/time";
import { getTranslations } from "next-intl/server";
import {
  BedDouble,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  Flower2,
  Package,
  ScrollText,
  Search,
  SquareCheckBig,
  TriangleAlert,
  Truck,
  UserRound,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { SearchField } from "@/components/ui/search-field";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { searchHref, type SearchKind } from "@/core/search";
import { searchRecords } from "@/core/search-records";
import { listTeam } from "@/core/people";
import { staffEmails } from "@/core/staff-emails";
import { can, getWorkspace } from "@/core/tenancy";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("app.search");
  return { title: t("title") };
}

type Hit = { href: string; title: string; detail?: string };
type GroupKey = SearchKind | "people";

/** One icon per kind of result, as in the menu. */
const GROUP_ICONS: Record<GroupKey, LucideIcon> = {
  tasks: SquareCheckBig,
  procedures: BookOpen,
  checklists: ClipboardCheck,
  events: CalendarDays,
  maintenance: Wrench,
  issues: TriangleAlert,
  stock_items: Package,
  suppliers: Truck,
  audits: ClipboardList,
  treatments: Flower2,
  rooms: BedDouble,
  licences: ScrollText,
  people: UserRound,
};

/**
 * Searches what the user can already see: one database call for records (Phase A2) plus the
 * team list. Both run as the signed-in user, so RLS limits results to their organisation,
 * modules and permissions. Spa guests, consultations, HR and pay are never searched.
 */
export default async function SearchPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/search">) {
  const { orgSlug } = await params;
  const { q: raw } = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const [t, tTasks, tIncidents, tMaintenance, tEvents, tLicences] = await Promise.all([
    getTranslations("app.search"),
    getTranslations("tasks.statuses"),
    getTranslations("incidents.statuses"),
    getTranslations("maintenance.statuses"),
    getTranslations("events.statuses"),
    getTranslations("regulatory.licences.types"),
  ]);
  const q = (typeof raw === "string" ? raw : "").trim().slice(0, 80);
  const base = `/app/${ws.organisation.slug}`;
  const m = ws.enabledModules;
  const hrefOpts = { manageChecklists: can(ws, "checklists.manage"), stock: m.has("stock") };

  /** A status shown beside a record, in words; unknown values are left out. */
  const statusOf = (kind: SearchKind, detail: string | null): string | undefined => {
    if (!detail) return undefined;
    const tr =
      kind === "tasks"
        ? tTasks
        : kind === "issues"
          ? tIncidents
          : kind === "maintenance"
            ? tMaintenance
            : kind === "events"
              ? tEvents
              : null;
    if (kind === "licences") return detail;
    return tr && tr.has(detail) ? tr(detail) : undefined;
  };
  const titleOf = (kind: SearchKind, title: string): string =>
    kind === "rooms"
      ? t("room", { number: title })
      : kind === "licences" && tLicences.has(title)
        ? tLicences(title)
        : title;

  const groups: { key: GroupKey; hits: Hit[] }[] = [];
  if (q.length >= 2) {
    const [records, team] = await Promise.all([
      searchRecords(ws, q),
      m.has("staff") && can(ws, "staff.view") ? listTeam(ws) : null,
    ]);
    for (const { kind, records: rows } of records) {
      groups.push({
        key: kind,
        hits: rows.map((r) => ({
          href: searchHref(kind, r.id, base, hrefOpts),
          title: titleOf(kind, r.title),
          detail: statusOf(kind, r.detail),
        })),
      });
    }
    const needle = q.toLowerCase();
    const reach = (team ?? []).filter((p) => p.inReach);
    // Supervisors and managers can also find people by email address.
    const emails = await staffEmails(
      ws,
      reach.map((p) => p.membershipId),
    );
    groups.push({
      key: "people",
      hits: reach
        .filter(
          (p) =>
            p.name.toLowerCase().includes(needle) ||
            (emails.get(p.membershipId) ?? "").toLowerCase().includes(needle),
        )
        .slice(0, 8)
        .map((p) => ({
          href: `${base}/staff/${p.membershipId}`,
          title: p.name,
          detail: p.roleName,
        })),
    });
  }
  const found = groups.filter((g) => g.hits.length > 0);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader kicker={formatLongDate(new Date())} title={t("title")} />
      <form role="search">
        <SearchField
          id="search-page-input"
          label={t("label")}
          hideLabel
          name="q"
          defaultValue={q}
          minLength={2}
          maxLength={80}
          autoFocus={!q}
          placeholder={t("placeholder")}
          enterKeyHint="search"
        />
      </form>
      {q.length < 2 ? (
        <p className="text-muted-foreground text-sm">{t("hint")}</p>
      ) : found.length === 0 ? (
        <Card>
          <EmptyState icon={Search} title={t("none", { q })} body={t("noneHint")} />
        </Card>
      ) : (
        found.map((g) => (
          <section key={g.key} aria-labelledby={`search-${g.key}`} className="flex flex-col gap-2">
            <h2 id={`search-${g.key}`} className="eyebrow px-1">
              {t(`groups.${g.key}`)}
            </h2>
            <ListRows>
              {g.hits.map((h) => (
                <ListRow
                  key={h.href + h.title}
                  href={h.href}
                  icon={GROUP_ICONS[g.key]}
                  title={h.title}
                  meta={h.detail}
                />
              ))}
            </ListRows>
          </section>
        ))
      )}
    </div>
  );
}
