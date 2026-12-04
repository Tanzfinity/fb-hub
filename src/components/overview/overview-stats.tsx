import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import {
  ClipboardCheck,
  Inbox,
  SquareCheckBig,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { canApprove, countApprovals } from "@/components/approvals/approvals";
import type { Workspace } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import { nowMs } from "@/core/time";
import { cn } from "@/lib/utils";
import { getTodaysChecklists } from "@/components/overview/todays-checklists";

type Stat = {
  key: string;
  icon: LucideIcon;
  label: string;
  value: string;
  note: string | null;
  alert: boolean;
  href: string;
};

/**
 * Headline numbers for the selected property, only where Taventra Hub holds the data:
 * today's checks, open tasks, open issues and approvals waiting. Every count
 * runs under the manager's RLS, so department scoping applies.
 */
export async function OverviewStats({ ws }: { ws: Workspace }) {
  const t = await getTranslations("overview");
  const m = ws.enabledModules;
  const base = `/app/${ws.organisation.slug}`;
  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);
  const org = ws.organisation.id;
  const nowIso = new Date(nowMs()).toISOString();

  const tasksQuery = () => {
    let q = supabase
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("organisation_id", org)
      .eq("status", "open");
    if (current) q = q.or(`location_id.is.null,location_id.eq.${current.id}`);
    return q;
  };
  const issuesQuery = () => {
    let q = supabase
      .from("incident_reports")
      .select("id", { count: "exact", head: true })
      .eq("organisation_id", org)
      .neq("status", "resolved");
    if (current) q = q.eq("location_id", current.id);
    return q;
  };

  const [checks, openTasks, overdueTasks, openIssues, urgentIssues, approvals] = await Promise.all([
    m.has("daily_operations")
      ? getTodaysChecklists(org)
      : Promise.resolve({ data: null }),
    m.has("tasks") ? tasksQuery() : Promise.resolve({ count: null }),
    m.has("tasks") ? tasksQuery().lt("due_at", nowIso) : Promise.resolve({ count: null }),
    m.has("incidents") ? issuesQuery() : Promise.resolve({ count: null }),
    m.has("incidents")
      ? issuesQuery().in("severity", ["high", "critical"])
      : Promise.resolve({ count: null }),
    canApprove(ws) ? countApprovals(ws) : Promise.resolve(null),
  ]);

  const stats: Stat[] = [];
  if (checks.data) {
    const rows = checks.data.filter((r) => !current || r.location_id === current.id);
    const done = rows.filter((r) => r.run_status === "completed").length;
    const overdue = rows.filter((r) => r.is_overdue).length;
    stats.push({
      key: "checks",
      icon: ClipboardCheck,
      label: t("checks"),
      value: `${done}/${rows.length}`,
      note: overdue ? t("overdue", { count: overdue }) : null,
      alert: overdue > 0,
      href: `${base}/checklists`,
    });
  }
  if (openTasks.count !== null) {
    stats.push({
      key: "tasks",
      icon: SquareCheckBig,
      label: t("tasks"),
      value: String(openTasks.count),
      note: overdueTasks.count ? t("overdue", { count: overdueTasks.count }) : null,
      alert: (overdueTasks.count ?? 0) > 0,
      href: `${base}/tasks?view=team`,
    });
  }
  if (openIssues.count !== null) {
    stats.push({
      key: "issues",
      icon: TriangleAlert,
      label: t("issues"),
      value: String(openIssues.count),
      note: urgentIssues.count ? t("urgent", { count: urgentIssues.count }) : null,
      alert: (urgentIssues.count ?? 0) > 0,
      href: `${base}/issues`,
    });
  }
  if (approvals !== null) {
    stats.push({
      key: "approvals",
      icon: Inbox,
      label: t("approvals"),
      value: String(approvals),
      note: null,
      alert: false,
      href: `${base}/approvals`,
    });
  }
  if (stats.length === 0) return null;

  return (
    <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label={t("label")}>
      {stats.map((s) => (
        <li key={s.key} className="min-w-0">
          <Link
            href={s.href}
            className="border-border bg-surface hover:bg-surface-muted flex h-full flex-col gap-1 rounded-lg border p-4"
          >
            <span className="text-muted-foreground flex items-center gap-2 text-sm font-medium">
              <s.icon className="size-4 shrink-0" aria-hidden />
              <span className="truncate">{s.label}</span>
            </span>
            <span className="text-3xl font-extrabold tabular-nums">{s.value}</span>
            <span
              className={cn(
                "text-xs font-semibold",
                s.alert ? "text-danger" : "text-muted-foreground",
              )}
            >
              {s.note ?? " "}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
