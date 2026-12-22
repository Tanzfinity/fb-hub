import { cache } from "react";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { ListChecks } from "lucide-react";
import { actionIcon } from "./action-icons";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { AssigneesProvider, ManagePanel } from "./manage-panel";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { retryAfterTimeout } from "@/lib/supabase/retry";
import { formatDate, formatDateTime, nowMs } from "@/core/time";
import type { Workspace } from "@/core/tenancy";
import { actionRowView, hoursOpen, type ActionItem } from "@/core/action-centre";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { overdueLabel } from "@/core/late-by";

export { actionIcon };

async function readActionItems(ws: Workspace, retry: boolean): Promise<ActionItem[] | null> {
  const supabase = await createClient();
  // Every page of the list (a large group can pass the 1,000-row limit), in the same
  // order as the function: most urgent first, then by due time.
  const read = () =>
    fetchAll((from, to) =>
      supabase
        .rpc("action_centre", { p_org: ws.organisation.id })
        .order("severity")
        .order("escalated", { ascending: false })
        .order("due_at", { nullsFirst: false })
        .order("kind")
        .order("ref_id")
        .range(from, to),
    );
  const { data, error } = await (retry ? retryAfterTimeout(read) : read());
  // Never show "nothing needs attention" when the list could not be loaded.
  if (error) {
    console.error("action_centre failed", error.code, error.message);
    return null;
  }
  return data ?? [];
}

/**
 * Everything that needs the signed-in person's attention, with priority, owner
 * and snooze. Null when it could not be loaded, so callers never show an empty
 * list ("nothing needs attention") by mistake.
 *
 * A statement timeout (a cold database under the Overview's first burst) is tried once
 * more after a short pause; see retryAfterTimeout. A second failure shows "could not load".
 */
export const getActionItems = cache((ws: Workspace) => readActionItems(ws, true));

/**
 * The same list, read once with no automatic second try: for a panel that loads after the
 * page and has its own "Try again" button. Null means it failed; the caller must say so.
 */
export const getActionItemsOnce = cache((ws: Workspace) => readActionItems(ws, false));

type T = Awaited<ReturnType<typeof getTranslations<"actionCentre">>>;

/** The second line for an item (counts and names worded for people). */
export function actionDetail(item: ActionItem, t: T) {
  if (item.kind === "timesheets_to_approve") {
    return t("timesheetsCount", { count: Number(item.detail) || 0 });
  }
  if (item.kind === "stock_low") {
    return t("stockLowCount", { count: Number(item.detail) || 0 });
  }
  if (item.kind === "stocktake_approval" || item.kind === "stocktake_open") {
    return t("stocktakeWhat", { category: item.detail || "everything" });
  }
  if (item.kind === "event_sheet_unissued") {
    return t("eventSheetWhat", { state: item.detail === "changed" ? "changed" : "new" });
  }
  if (item.kind === "event_numbers_due") {
    return t("eventNumbersWhere", { property: item.detail ?? "" });
  }
  if (item.kind === "event_task_mine") {
    return t("eventTaskFor", { event: item.detail ?? "" });
  }
  if (item.kind === "haccp_change_recorded") {
    return t("haccpChangesCount", { count: Number(item.detail) || 0 });
  }
  if (item.kind === "haccp_no_plan") {
    return t("haccpNoPlanWhat");
  }
  if (item.kind === "haccp_review_due" || item.kind === "supplier_review_due") {
    return item.detail ? t("reviewBy", { date: formatDate(item.detail) }) : null;
  }
  if (item.kind === "supplier_document_expiring" && item.due_at) {
    return t("expiresOn", { title: item.detail ?? "", date: formatDate(item.due_at) });
  }
  return item.detail;
}

type TC = Awaited<ReturnType<typeof getTranslations<"common">>>;

/**
 * One item as a list row, with the Overview's urgent treatment: critical or overdue rows are
 * red, important amber. Status is always in words: the priority pill, "Escalated" and how late.
 */
function ItemLink({ item, base, t, tc }: { item: ActionItem; base: string; t: T; tc: TC }) {
  const view = actionRowView(item, nowMs());
  const hours = item.escalated ? hoursOpen(item.due_at) : 0;
  return (
    <ListRow
      href={`${base}${item.link}`}
      icon={actionIcon(item.kind)}
      tone={view.tone}
      fullTitle
      className="max-sm:flex-wrap"
      title={`${t(`kinds.${item.kind}`)}: ${item.title}`}
      meta={[
        view.late ? overdueLabel(view.late, tc) : null,
        actionDetail(item, t),
        item.due_at ? formatDateTime(item.due_at) : null,
        item.owner_name ? t("ownedBy", { name: item.owner_name }) : null,
      ]
        .filter(Boolean)
        .join(" · ")}
      trailing={
        // On phones the badges go on their own line under the text (owner's narrow screens):
        // beside it they never shrink and left the title one letter wide.
        <span className="flex shrink-0 flex-wrap justify-end gap-1.5 max-sm:order-last max-sm:basis-full max-sm:justify-start max-sm:pl-12">
          {item.escalated ? <Badge tone="danger">{t("escalated", { hours })}</Badge> : null}
          <Badge tone={view.pill}>{t(`severity.${item.severity}`)}</Badge>
        </span>
      }
    />
  );
}

/**
 * Compact list for the overview and staff home: open items, most urgent first.
 * Snoozed items are left out here; the Action Centre page shows them separately.
 */
export async function ActionList({
  ws,
  limit,
  exclude,
  only,
  viewAllHref,
  locationId,
}: {
  ws: Workspace;
  limit?: number;
  /** Only kinds this accepts (an area dashboard's own items). */
  only?: (kind: string) => boolean;
  /** Where "View all" goes (defaults to the whole Action Centre). */
  viewAllHref?: string;
  /** Kinds already shown elsewhere on the page. */
  exclude?: string[];
  /** Only this property (items without a property still show). */
  locationId?: string;
}) {
  const [t, tc] = await Promise.all([getTranslations("actionCentre"), getTranslations("common")]);
  // action_centre() only returns snoozed_until while the snooze is still running.
  const all = await getActionItems(ws);
  if (!all) return <Alert tone="warning">{t("loadFailed")}</Alert>;
  const items = all.filter(
    (i) =>
      !exclude?.includes(i.kind) &&
      (!only || only(i.kind)) &&
      !i.snoozed_until &&
      (!locationId || !i.location_id || i.location_id === locationId),
  );
  const shown = limit ? items.slice(0, limit) : items;
  const base = `/app/${ws.organisation.slug}`;

  if (shown.length === 0) {
    return <EmptyState icon={ListChecks} title={t("empty")} body={t("emptyHint")} />;
  }

  return (
    <div className="flex flex-col gap-3">
      <ListRows>
        {shown.map((item) => (
          <ItemLink key={`${item.kind}-${item.ref_id}`} item={item} base={base} t={t} tc={tc} />
        ))}
      </ListRows>
      {limit && items.length > limit ? (
        <Link
          href={viewAllHref ?? `${base}/actions`}
          className="text-primary self-start text-sm font-semibold hover:underline"
        >
          {t("viewAll", { count: items.length })}
        </Link>
      ) : null}
    </div>
  );
}

/** Full list for the Action Centre page, with owner and snooze controls for managers. */
export async function ManagedActionList({
  ws,
  items,
  manage,
  assignees,
  meId,
  emptyTitle,
}: {
  ws: Workspace;
  items: ActionItem[];
  manage: boolean;
  assignees: { user_id: string; name: string }[];
  meId: string;
  emptyTitle?: string;
}) {
  const [t, tc] = await Promise.all([getTranslations("actionCentre"), getTranslations("common")]);
  const base = `/app/${ws.organisation.slug}`;
  const slug = ws.organisation.slug;

  if (items.length === 0) {
    return <EmptyState icon={ListChecks} title={emptyTitle ?? t("empty")} body={t("emptyHint")} />;
  }

  return (
    <AssigneesProvider assignees={assignees}>
      <ListRows>
        {items.map((item) => {
          const key = `${item.kind}-${item.ref_id}`;
          const snoozed = !!item.snoozed_until;
          return (
            <li key={key} className="flex flex-col">
              <ItemLink item={item} base={base} t={t} tc={tc} />
              {snoozed ? (
                <p className="text-muted-foreground px-4 pb-2 text-xs">
                  {t("snoozedUntil", { when: formatDateTime(item.snoozed_until!) })}
                  {item.snooze_note ? ` · ${item.snooze_note}` : ""}
                </p>
              ) : null}
              {manage ? (
                <div className="px-4 pb-3">
                  <ManagePanel
                    slug={slug}
                    kind={item.kind}
                    refId={item.ref_id}
                    title={item.title}
                    ownerId={item.owner_id}
                    meId={meId}
                    snoozed={snoozed}
                  />
                </div>
              ) : null}
            </li>
          );
        })}
      </ListRows>
    </AssigneesProvider>
  );
}
