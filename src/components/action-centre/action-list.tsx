import { cache } from "react";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import {
  AlertTriangle,
  BookOpenCheck,
  CalendarClock,
  CalendarHeart,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  ClipboardSignature,
  Clock4,
  FileCheck2,
  Hand,
  ListChecks,
  Megaphone,
  MessagesSquare,
  Repeat,
  ShieldAlert,
  SprayCan,
  SquareCheckBig,
  Thermometer,
  Timer,
  TriangleAlert,
  UserX,
  UtensilsCrossed,
  Wrench,
  Hammer,
  BadgeAlert,
  Package,
  PartyPopper,
  type LucideIcon,
} from "lucide-react";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/core/time";
import type { Workspace } from "@/core/tenancy";
import { hoursOpen, type ActionItem } from "@/core/action-centre";
import {
  assignActionItem,
  releaseActionItem,
  snoozeActionItem,
  takeActionItem,
  unsnoozeActionItem,
} from "@/core/action-centre-actions";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = {
  checklist_overdue: ClipboardCheck,
  corrective_action: AlertTriangle,
  sop_acknowledgement: BookOpenCheck,
  sop_review: FileCheck2,
  task_overdue: SquareCheckBig,
  handover_unacknowledged: MessagesSquare,
  incident_open: TriangleAlert,
  briefing_unread: Megaphone,
  allergen_review: ShieldAlert,
  allergen_unapproved: UtensilsCrossed,
  allergen_unread: BookOpenCheck,
  cleaning_missed: SprayCan,
  temperature_missing: Thermometer,
  checklist_countersign: ClipboardSignature,
  clock_in_missing: UserX,
  open_shift_soon: CalendarClock,
  leave_pending: CalendarHeart,
  claim_pending: Hand,
  swap_pending: Repeat,
  availability_pending: Clock4,
  timesheets_to_approve: Timer,
  maintenance_urgent: Wrench,
  maintenance_overdue: Wrench,
  maintenance_mine: Wrench,
  service_due: Hammer,
  warranty_expiring: BadgeAlert,
  audit_approval: ClipboardCheck,
  audit_action_overdue: ListChecks,
  audit_action_mine: ListChecks,
  audit_due: ClipboardList,
  stock_low: Package,
  stocktake_approval: ClipboardCheck,
  stocktake_open: ClipboardList,
  event_numbers_due: PartyPopper,
  event_sheet_unissued: PartyPopper,
  event_task_mine: PartyPopper,
};

const SEVERITY = {
  1: { tone: "danger", bar: "border-l-danger" },
  2: { tone: "warning", bar: "border-l-warning" },
  3: { tone: "info", bar: "border-l-info" },
} as const;

/**
 * Everything that needs the signed-in person's attention, with priority, owner
 * and snooze. Null when it could not be loaded, so callers never show an empty
 * list ("nothing needs attention") by mistake.
 */
export const getActionItems = cache(async (ws: Workspace): Promise<ActionItem[] | null> => {
  const supabase = await createClient();
  const load = () => supabase.rpc("action_centre", { p_org: ws.organisation.id });
  let { data, error } = await load();
  // One retry after a statement timeout (57014): a brief spike on the database
  // should not leave a manager without their list.
  if (error?.code === "57014") ({ data, error } = await load());
  // Never show "nothing needs attention" when the list could not be loaded.
  if (error) {
    console.error("action_centre failed", error.code, error.message);
    return null;
  }
  return data ?? [];
});

type T = Awaited<ReturnType<typeof getTranslations<"actionCentre">>>;

function detailOf(item: ActionItem, t: T) {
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
  return item.detail;
}

function ItemLink({ item, base, t }: { item: ActionItem; base: string; t: T }) {
  const Icon = ICONS[item.kind] ?? ListChecks;
  const sev = SEVERITY[item.severity as 1 | 2 | 3] ?? SEVERITY[3];
  const hours = item.escalated ? hoursOpen(item.due_at) : 0;
  return (
    <Link
      href={`${base}${item.link}`}
      className={cn(
        "border-border bg-background hover:bg-surface-muted flex items-center gap-3 rounded-md border border-l-4 p-3",
        sev.bar,
      )}
    >
      <Icon className="text-muted-foreground size-5 shrink-0" aria-hidden />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-semibold">
          {t(`kinds.${item.kind}`)}: {item.title}
        </span>
        <span className="text-muted-foreground truncate text-xs">
          {[
            detailOf(item, t),
            item.due_at ? formatDateTime(item.due_at) : null,
            item.owner_name ? t("ownedBy", { name: item.owner_name }) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </span>
      {item.escalated ? <Badge tone="danger">{t("escalated", { hours })}</Badge> : null}
      <span className="sr-only sm:hidden">{t(`severity.${item.severity}`)}</span>
      <Badge tone={sev.tone} className="hidden sm:inline-flex">
        {t(`severity.${item.severity}`)}
      </Badge>
      <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
    </Link>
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
  locationId,
}: {
  ws: Workspace;
  limit?: number;
  /** Kinds already shown elsewhere on the page. */
  exclude?: string[];
  /** Only this property (items without a property still show). */
  locationId?: string;
}) {
  const t = await getTranslations("actionCentre");
  // action_centre() only returns snoozed_until while the snooze is still running.
  const all = await getActionItems(ws);
  if (!all) return <Alert tone="warning">{t("loadFailed")}</Alert>;
  const items = all.filter(
    (i) =>
      !exclude?.includes(i.kind) &&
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
      <ul className="flex flex-col gap-2">
        {shown.map((item) => (
          <li key={`${item.kind}-${item.ref_id}`}>
            <ItemLink item={item} base={base} t={t} />
          </li>
        ))}
      </ul>
      {limit && items.length > limit ? (
        <Link
          href={`${base}/actions`}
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
  const t = await getTranslations("actionCentre");
  const base = `/app/${ws.organisation.slug}`;
  const slug = ws.organisation.slug;

  if (items.length === 0) {
    return <EmptyState icon={ListChecks} title={emptyTitle ?? t("empty")} body={t("emptyHint")} />;
  }

  return (
    <ul className="flex flex-col gap-2">
      {items.map((item) => {
        const key = `${item.kind}-${item.ref_id}`;
        const hidden = (
          <>
            <input type="hidden" name="orgSlug" value={slug} />
            <input type="hidden" name="kind" value={item.kind} />
            <input type="hidden" name="ref" value={item.ref_id} />
          </>
        );
        const snoozed = !!item.snoozed_until;
        return (
          <li key={key} className="flex flex-col gap-1">
            <ItemLink item={item} base={base} t={t} />
            {snoozed ? (
              <p className="text-muted-foreground px-1 text-xs">
                {t("snoozedUntil", { when: formatDateTime(item.snoozed_until!) })}
                {item.snooze_note ? ` · ${item.snooze_note}` : ""}
              </p>
            ) : null}
            {manage ? (
              <details className="group px-1">
                <summary className="text-primary w-fit cursor-pointer text-xs font-semibold">
                  {t("manage")}
                  <span className="sr-only">: {item.title}</span>
                </summary>
                <div className="mt-2 flex flex-wrap items-end gap-3">
                  {item.owner_id === meId ? (
                    <ActionForm action={releaseActionItem} className="gap-2">
                      {hidden}
                      <SubmitButton size="sm" variant="secondary">
                        {t("release")}
                      </SubmitButton>
                    </ActionForm>
                  ) : (
                    <ActionForm action={takeActionItem} className="gap-2">
                      {hidden}
                      <SubmitButton size="sm" variant="secondary">
                        {t("take")}
                      </SubmitButton>
                    </ActionForm>
                  )}
                  {assignees.length > 0 ? (
                    <ActionForm action={assignActionItem} className="flex-row items-end gap-2">
                      {hidden}
                      <Field id={`owner-${key}`} label={t("giveTo")}>
                        <Select
                          name="owner"
                          required
                          defaultValue={item.owner_id ?? ""}
                          className="h-9 text-sm"
                        >
                          <option value="" disabled>
                            {t("choosePerson")}
                          </option>
                          {assignees.map((a) => (
                            <option key={a.user_id} value={a.user_id}>
                              {a.name}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <SubmitButton size="sm" variant="secondary">
                        {t("give")}
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                  {snoozed ? (
                    <ActionForm action={unsnoozeActionItem} className="gap-2">
                      {hidden}
                      <SubmitButton size="sm" variant="secondary">
                        {t("unsnooze")}
                      </SubmitButton>
                    </ActionForm>
                  ) : (
                    <ActionForm
                      action={snoozeActionItem}
                      className="flex-row flex-wrap items-end gap-2"
                    >
                      {hidden}
                      <Field id={`for-${key}`} label={t("snoozeFor")}>
                        <Select name="for" defaultValue="1" className="h-9 text-sm">
                          <option value="1">{t("snoozeOptions.1")}</option>
                          <option value="4">{t("snoozeOptions.4")}</option>
                          <option value="tomorrow">{t("snoozeOptions.tomorrow")}</option>
                        </Select>
                      </Field>
                      <Field id={`note-${key}`} label={t("snoozeNote")}>
                        <Input name="note" maxLength={200} className="h-9 text-sm" />
                      </Field>
                      <SubmitButton size="sm" variant="secondary">
                        {t("snooze")}
                      </SubmitButton>
                    </ActionForm>
                  )}
                </div>
              </details>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
