import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import {
  BedDouble,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  Megaphone,
  Package,
  PartyPopper,
  Settings2,
  ShieldCheck,
  SquareCheckBig,
  TriangleAlert,
  UtensilsCrossed,
  Wrench,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { TileLink } from "@/components/workspace/tile-link";
import { canApprove } from "@/components/approvals/approvals";
import { createClient } from "@/lib/supabase/server";
import { can, type Workspace } from "@/core/tenancy";
import {
  addDays,
  formatDateTime,
  isoToLondonLocal,
  londonLocalToIso,
  londonToday,
} from "@/core/time";
import type { DepartmentCardKey } from "./cards";

/**
 * The shared cards of a department page. Each reads only its own rows, narrowed to the
 * department (or, for records with no department tag, to its property), under the person's
 * own RLS; a failed query shows a warning, never an empty card. Manage links only appear for
 * people who run the department, and only for pages their permissions open.
 */

export type DepartmentRow = {
  id: string;
  name: string;
  kind: string;
  location_id: string | null;
};

type Props = { ws: Workspace; dept: DepartmentRow; manages: boolean };

const linkClass =
  "text-accent-text inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-semibold hover:underline";

const base = (ws: Workspace) => `/app/${ws.organisation.slug}`;

async function LoadFailed() {
  const t = await getTranslations("departmentPage");
  return <Alert tone="warning">{t("cardFailed")}</Alert>;
}

function ListCard({
  icon: Icon,
  title,
  href,
  seeAll,
  empty,
  count,
  children,
}: {
  icon: typeof Megaphone;
  title: string;
  href: string;
  seeAll: string;
  empty: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <Card className="h-full">
      <CardHeader
        action={
          <Link href={href} className={linkClass}>
            {seeAll}
          </Link>
        }
      >
        <CardTitle className="flex items-center gap-2">
          <Icon className="text-accent-text size-5" aria-hidden />
          {title}
          {count ? <Badge tone="neutral">{count}</Badge> : null}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {count === 0 ? <p className="text-muted-foreground text-sm">{empty}</p> : children}
      </CardContent>
    </Card>
  );
}

const rowLink =
  "hover:bg-surface-muted -mx-2 flex min-h-11 items-center gap-2 rounded-md px-2 py-1.5";

async function ManageCard({ ws, dept, manages }: Props) {
  if (!manages) return null;
  const t = await getTranslations("departmentPage");
  const b = base(ws);
  const m = ws.enabledModules;
  const links = [
    m.has("rota") && can(ws, "rota.manage")
      ? { href: `${b}/rota?dept=${dept.id}`, label: t("manage.rota") }
      : null,
    canApprove(ws) ? { href: `${b}/approvals`, label: t("manage.approvals") } : null,
    m.has("tasks") && can(ws, "tasks.manage")
      ? { href: `${b}/tasks`, label: t("manage.tasks") }
      : null,
    m.has("briefings") && can(ws, "briefings.publish")
      ? { href: `${b}/briefings/new`, label: t("manage.briefing") }
      : null,
    m.has("staff") && can(ws, "staff.view")
      ? { href: `${b}/staff`, label: t("manage.team") }
      : null,
    can(ws, "locations.manage")
      ? { href: `${b}/settings/locations`, label: t("manage.settings") }
      : null,
  ].filter((l): l is { href: string; label: string } => l !== null);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Settings2 className="text-accent-text size-5" aria-hidden />
          {t("manage.title")}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {links.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("manage.none")}</p>
        ) : (
          <ul className="flex flex-wrap gap-x-6 gap-y-1">
            {links.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className={linkClass}>
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

async function OnShiftCard({ ws, dept }: Props) {
  const t = await getTranslations("departmentPage");
  const supabase = await createClient();
  const today = londonToday();
  const { data, error } = await supabase
    .from("shifts")
    .select("id, membership_id, starts_at, ends_at, role_label")
    .eq("organisation_id", ws.organisation.id)
    .eq("department_id", dept.id)
    .eq("status", "published")
    .lt("starts_at", londonLocalToIso(`${addDays(today, 1)}T00:00`)!)
    .gt("ends_at", londonLocalToIso(`${today}T00:00`)!)
    .order("starts_at")
    .order("id")
    .limit(200);
  if (error) return <LoadFailed />;
  const shifts = data ?? [];
  const people = new Set(shifts.map((s) => s.membership_id).filter(Boolean)).size;
  return (
    <ListCard
      icon={CalendarDays}
      title={t("onShift.title")}
      href={`${base(ws)}/rota?dept=${dept.id}`}
      seeAll={t("onShift.open")}
      empty={t("onShift.empty")}
      count={shifts.length}
    >
      <p className="text-muted-foreground mb-2 text-sm">{t("onShift.people", { count: people })}</p>
      <ul className="flex flex-col gap-1 text-sm tabular-nums">
        {shifts.slice(0, 8).map((s) => (
          <li key={s.id} className="flex flex-wrap gap-x-2">
            <span className="font-semibold">
              {isoToLondonLocal(s.starts_at).slice(11, 16)}–
              {isoToLondonLocal(s.ends_at).slice(11, 16)}
            </span>
            {s.role_label ? <span className="text-muted-foreground">{s.role_label}</span> : null}
          </li>
        ))}
      </ul>
    </ListCard>
  );
}

async function TasksCard({ ws, dept }: Props) {
  const t = await getTranslations("departmentPage");
  const supabase = await createClient();
  const { data, count, error } = await supabase
    .from("tasks")
    .select("id, title, due_at", { count: "exact" })
    .eq("organisation_id", ws.organisation.id)
    .eq("department_id", dept.id)
    .eq("status", "open")
    .order("due_at", { ascending: true, nullsFirst: false })
    .order("id")
    .limit(5);
  if (error) return <LoadFailed />;
  return (
    <ListCard
      icon={SquareCheckBig}
      title={t("tasks.title")}
      href={`${base(ws)}/tasks`}
      seeAll={t("seeAll")}
      empty={t("tasks.empty")}
      count={count ?? 0}
    >
      <ul className="flex flex-col gap-1">
        {(data ?? []).map((task) => (
          <li key={task.id}>
            <Link href={`${base(ws)}/tasks/${task.id}`} className={rowLink}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{task.title}</span>
                {task.due_at ? (
                  <span className="text-muted-foreground text-xs">
                    {t("due", { time: formatDateTime(task.due_at) })}
                  </span>
                ) : null}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </ListCard>
  );
}

async function BriefingsCard({ ws, dept }: Props) {
  const t = await getTranslations("departmentPage");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("briefings")
    .select("id, title, published_at")
    .eq("organisation_id", ws.organisation.id)
    .eq("department_id", dept.id)
    .eq("briefing_date", londonToday())
    .is("archived_at", null)
    .order("published_at", { ascending: false })
    .limit(5);
  if (error) return <LoadFailed />;
  return (
    <ListCard
      icon={Megaphone}
      title={t("briefings.title")}
      href={`${base(ws)}/briefings`}
      seeAll={t("seeAll")}
      empty={t("briefings.empty")}
      count={(data ?? []).length}
    >
      <ul className="flex flex-col gap-1">
        {(data ?? []).map((b) => (
          <li key={b.id}>
            <Link href={`${base(ws)}/briefings/${b.id}`} className={rowLink}>
              <span className="truncate text-sm font-medium">{b.title}</span>
            </Link>
          </li>
        ))}
      </ul>
    </ListCard>
  );
}

async function IssuesCard({ ws, dept }: Props) {
  const t = await getTranslations("departmentPage");
  const supabase = await createClient();
  const { data, count, error } = await supabase
    .from("incident_reports")
    .select("id, title, reported_at", { count: "exact" })
    .eq("organisation_id", ws.organisation.id)
    .eq("department_id", dept.id)
    .neq("status", "resolved")
    .order("reported_at", { ascending: false })
    .order("id")
    .limit(5);
  if (error) return <LoadFailed />;
  return (
    <ListCard
      icon={TriangleAlert}
      title={t("issues.title")}
      href={`${base(ws)}/issues`}
      seeAll={t("seeAll")}
      empty={t("issues.empty")}
      count={count ?? 0}
    >
      <ul className="flex flex-col gap-1">
        {(data ?? []).map((i) => (
          <li key={i.id}>
            <Link href={`${base(ws)}/issues/${i.id}`} className={rowLink}>
              <span className="truncate text-sm font-medium">{i.title}</span>
            </Link>
          </li>
        ))}
      </ul>
    </ListCard>
  );
}

async function ChecksCard({ ws, dept }: Props) {
  const t = await getTranslations("departmentPage");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("todays_checklists", {
    p_organisation_id: ws.organisation.id,
  });
  if (error) return <LoadFailed />;
  // Checklists carry no department: the department's property (all, for a business-wide one).
  const rows = (data ?? []).filter((r) => !dept.location_id || r.location_id === dept.location_id);
  const left = rows.filter((r) => r.run_status !== "completed").length;
  return (
    <TileLink
      href={`${base(ws)}/checklists`}
      icon={ClipboardCheck}
      title={t("checks.title")}
      detail={
        rows.length === 0
          ? t("checks.none")
          : left === 0
            ? t("checks.done")
            : t("checks.left", { count: left })
      }
    />
  );
}

async function RoomsCard({ ws, dept }: Props) {
  const t = await getTranslations("departmentPage");
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("hk_rooms")
    .select("id", { count: "exact", head: true })
    .eq("organisation_id", ws.organisation.id)
    .eq("department_id", dept.id)
    .is("archived_at", null);
  if (error) return <LoadFailed />;
  return (
    <TileLink
      href={`${base(ws)}/housekeeping`}
      icon={BedDouble}
      title={t("rooms.title")}
      detail={t("rooms.count", { count: count ?? 0 })}
    />
  );
}

async function MaintenanceCard({ ws, dept }: Props) {
  const t = await getTranslations("departmentPage");
  const supabase = await createClient();
  let q = supabase
    .from("mt_jobs")
    .select("id", { count: "exact", head: true })
    .eq("organisation_id", ws.organisation.id)
    .in("status", ["reported", "assigned", "waiting"]);
  // Jobs carry no department: the department's property.
  if (dept.location_id) q = q.eq("location_id", dept.location_id);
  const { count, error } = await q;
  if (error) return <LoadFailed />;
  return (
    <TileLink
      href={`${base(ws)}/maintenance`}
      icon={Wrench}
      tone={count ? "warning" : "primary"}
      title={t("maintenance.title")}
      detail={t("maintenance.open", { count: count ?? 0 })}
    />
  );
}

function linkCard(
  icon: typeof Wrench,
  path: string,
  key: "foodSafety" | "allergens" | "stock" | "events" | "procedures",
) {
  return async function LinkCard({ ws }: Props) {
    const t = await getTranslations("departmentPage");
    return (
      <TileLink
        href={`${base(ws)}${path}`}
        icon={icon}
        title={t(`links.${key}.title`)}
        detail={t(`links.${key}.detail`)}
      />
    );
  };
}

export const DEPARTMENT_CARD_COMPONENTS: Record<
  DepartmentCardKey,
  (p: Props) => Promise<React.ReactNode>
> = {
  manage: ManageCard,
  on_shift: OnShiftCard,
  tasks: TasksCard,
  briefings: BriefingsCard,
  issues: IssuesCard,
  checks: ChecksCard,
  rooms: RoomsCard,
  maintenance: MaintenanceCard,
  food_safety: linkCard(ShieldCheck, "/food-safety", "foodSafety"),
  allergens: linkCard(UtensilsCrossed, "/allergens", "allergens"),
  stock: linkCard(Package, "/stock", "stock"),
  events: linkCard(PartyPopper, "/events", "events"),
  procedures: linkCard(BookOpen, "/sops", "procedures"),
};

/** Cards that take the full width from 640 px. */
export const WIDE_DEPARTMENT_CARDS: ReadonlySet<DepartmentCardKey> = new Set(["manage"]);
