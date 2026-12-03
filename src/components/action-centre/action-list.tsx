import Link from "next/link";
import { getTranslations } from "next-intl/server";
import {
  AlertTriangle,
  BookOpenCheck,
  ChevronRight,
  ClipboardCheck,
  ClipboardSignature,
  FileCheck2,
  ListChecks,
  Megaphone,
  MessagesSquare,
  ShieldAlert,
  SprayCan,
  SquareCheckBig,
  Thermometer,
  TriangleAlert,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/core/time";
import type { Workspace } from "@/core/tenancy";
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
};

const SEVERITY = {
  1: { tone: "danger", bar: "border-l-danger" },
  2: { tone: "warning", bar: "border-l-warning" },
  3: { tone: "info", bar: "border-l-info" },
} as const;

export async function getActionItems(ws: Workspace) {
  const supabase = await createClient();
  const { data } = await supabase.rpc("action_items", { p_organisation_id: ws.organisation.id });
  return data ?? [];
}

/** Prioritised list of what needs attention. Each item links to where it is fixed. */
export async function ActionList({
  ws,
  limit,
  exclude,
}: {
  ws: Workspace;
  limit?: number;
  /** Kinds already shown elsewhere on the page. */
  exclude?: string[];
}) {
  const t = await getTranslations("actionCentre");
  const items = (await getActionItems(ws)).filter((i) => !exclude?.includes(i.kind));
  const shown = limit ? items.slice(0, limit) : items;
  const base = `/app/${ws.organisation.slug}`;

  if (shown.length === 0) {
    return <EmptyState icon={ListChecks} title={t("empty")} body={t("emptyHint")} />;
  }

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-2">
        {shown.map((item) => {
          const Icon = ICONS[item.kind] ?? ListChecks;
          const sev = SEVERITY[(item.severity as 1 | 2 | 3) ?? 3] ?? SEVERITY[3];
          return (
            <li key={`${item.kind}-${item.ref_id}`}>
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
                    {[item.detail, item.due_at ? formatDateTime(item.due_at) : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <Badge tone={sev.tone}>{t(`severity.${item.severity}`)}</Badge>
                <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
              </Link>
            </li>
          );
        })}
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
