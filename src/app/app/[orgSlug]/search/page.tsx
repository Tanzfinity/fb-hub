import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ListRow } from "@/components/ui/list-row";
import { TintBox } from "@/components/ui/tint-box";
import { SearchField } from "@/components/ui/search-field";
import { PageHeader } from "@/components/app-shell/page-header";
import { filterPages } from "@/components/app-shell/jump-filter";
import { jumpPages } from "@/components/app-shell/jump-pages";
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
type GroupKey = SearchKind | "people" | "pages";

/**
 * Searches what the user can already see: the pages they may open, one database call for records (Phase A2) plus the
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
    const [pages, records, team] = await Promise.all([
      jumpPages(ws),
      searchRecords(ws, q),
      m.has("staff") && can(ws, "staff.view") ? listTeam(ws) : null,
    ]);
    groups.push({
      key: "pages",
      hits: filterPages(pages, q).map((p) => ({ href: p.href, title: p.label, detail: p.group })),
    });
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
    <div className="flex w-full flex-col gap-6">
      <PageHeader title={t("title")} />
      <form role="search" className="max-w-3xl">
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
        <EmptyState title={t("none", { q })} body={t("noneHint")} />
      ) : (
        // One box: the kinds of record are its parts, each with its own heading.
        <TintBox
          heading="h2"
          title={t("results")}
          count={found.reduce((n, g) => n + g.hits.length, 0)}
          tone="peach"
        >
          {found.map((g) => (
            <section
              key={g.key}
              aria-labelledby={`search-${g.key}`}
              className="border-border border-t"
            >
              <h3
                id={`search-${g.key}`}
                className="text-muted-foreground px-5 pt-3 pb-1 text-[15px] font-semibold"
              >
                {t(`groups.${g.key}`)}
              </h3>
              <ul className="divide-border divide-y">
                {g.hits.map((h) => (
                  <li key={h.href + h.title}>
                    <ListRow href={h.href} title={h.title} meta={h.detail} fullTitle />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </TintBox>
      )}
    </div>
  );
}
