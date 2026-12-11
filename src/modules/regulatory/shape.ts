import { CARD_ITEMS, type PlatformStatus } from "./status";
import { REG_CATEGORIES, isRegCategory, type DocType, type RegCategory } from "./categories";
import type { Nation } from "./jurisdiction";

/** One row of public.reg_dashboard(): an item in a category, at most three per category. */
export type DashboardRow = {
  category: string;
  item_id: string;
  title: string;
  authority: string | null;
  doc_type: string | null;
  status: string;
  published_at: string | null;
  first_seen_at: string;
  latest_version_at: string;
  version_count: number;
  canonical_url: string;
  jurisdictions: string[];
};

export type CardItem = {
  id: string;
  title: string;
  authority: string | null;
  docType: DocType | null;
  status: PlatformStatus;
  publishedAt: string | null;
  firstSeenAt: string;
  latestVersionAt: string;
  versionCount: number;
  url: string;
  nations: Nation[];
};

export type AreaCard = { category: RegCategory; items: CardItem[]; monitored: boolean };

export type SourceState = "not_checked" | "working" | "failing" | "blocked" | "disabled";

const latest = (i: CardItem) => Math.max(Date.parse(i.firstSeenAt), Date.parse(i.latestVersionAt));

/** The 11 dashboard cards in order, newest three items each; monitored when a working source covers it. */
export function toCards(
  rows: readonly DashboardRow[],
  sources: readonly { categories: readonly string[]; status: SourceState }[],
): AreaCard[] {
  const byCategory = new Map<RegCategory, CardItem[]>();
  for (const r of rows) {
    if (!isRegCategory(r.category)) continue;
    const list = byCategory.get(r.category) ?? [];
    list.push({
      id: r.item_id,
      title: r.title,
      authority: r.authority,
      docType: (r.doc_type as DocType | null) ?? null,
      status: r.status as PlatformStatus,
      publishedAt: r.published_at,
      firstSeenAt: r.first_seen_at,
      latestVersionAt: r.latest_version_at,
      versionCount: r.version_count,
      url: r.canonical_url,
      nations: r.jurisdictions as Nation[],
    });
    byCategory.set(r.category, list);
  }
  return REG_CATEGORIES.map((category) => ({
    category,
    items: (byCategory.get(category) ?? [])
      .sort((a, b) => latest(b) - latest(a))
      .slice(0, CARD_ITEMS),
    monitored: sources.some((s) => s.status === "working" && s.categories.includes(category)),
  }));
}

export type Health = { lastSuccessAt: string | null; working: number; failing: number };

/** Monitoring health in one line: working and failing (or blocked) sources and the last success. */
export function toHealth(
  sources: readonly { status: SourceState; last_success_at: string | null }[],
): Health {
  let lastSuccessAt: string | null = null;
  for (const s of sources) {
    if (s.last_success_at && (!lastSuccessAt || s.last_success_at > lastSuccessAt)) {
      lastSuccessAt = s.last_success_at;
    }
  }
  return {
    lastSuccessAt,
    working: sources.filter((s) => s.status === "working").length,
    failing: sources.filter((s) => s.status === "failing" || s.status === "blocked").length,
  };
}
