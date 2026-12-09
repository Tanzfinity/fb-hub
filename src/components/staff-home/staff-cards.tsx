import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import {
  BookOpen,
  CalendarClock,
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Megaphone,
  SquareCheckBig,
  TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { RichText } from "@/components/ui/rich-text";
import { ActionList } from "@/components/action-centre/action-list";
import { createClient } from "@/lib/supabase/server";
import { can, type Workspace } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import { formatDate, formatDateTime, isoToLondonLocal, londonToday, nowMs } from "@/core/time";
import { BriefingAck } from "@/modules/briefings/components/briefing-ack";
import { asAnnounced, mineOrAnnouncedMine } from "@/modules/rota/announced";
import type { StaffCardKey } from "./cards";
import { proceduresForPerson, requestSummary } from "./summaries";

/**
 * The staff home's cards, one async component each (each in its own Suspense boundary, so a
 * slow or failing card never holds up the rest). Every query runs under the person's own RLS
 * and is narrowed to them; a failed query shows a warning, never "nothing to do".
 */

type Props = { ws: Workspace };

const linkClass =
  "text-accent-text inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-semibold hover:underline";

async function LoadFailed() {
  const t = await getTranslations("staffHome");
  return <Alert tone="warning">{t("cardFailed")}</Alert>;
}

async function ReportIssueCard({ ws }: Props) {
  const t = await getTranslations("staffHome");
  return (
    <Button asChild size="lg" variant="accent" className="h-14 w-full text-base sm:w-auto">
      <Link href={`/app/${ws.organisation.slug}/issues/new`}>
        <TriangleAlert aria-hidden />
        {t("reportIssue")}
      </Link>
    </Button>
  );
}

async function ClockCard({ ws }: Props) {
  const t = await getTranslations("staffHome");
  const { current } = await getCurrentProperty(ws);
  if (!current || !can(ws, "time.clock")) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("clock_status", {
    p_org: ws.organisation.id,
    p_location: current.id,
  });
  if (error) return <LoadFailed />;
  const state = data as {
    state: "in" | "break" | "out";
    clock_in_at?: string;
    configured: boolean;
    method: string | null;
  } | null;
  if (!state?.configured) return null;
  return (
    <Card className={state.state === "out" ? "" : "border-success/40"}>
      <CardContent className="flex items-center gap-4 pt-(--card-pad)">
        <Clock className="text-accent-text size-6 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">{t("clockTitle")}</h2>
          <p className="text-lg font-bold">
            {state.state === "out"
              ? t("clockOut")
              : state.state === "break"
                ? t("clockBreak")
                : t("clockIn", { since: isoToLondonLocal(state.clock_in_at ?? "").slice(11, 16) })}
          </p>
          <p className="text-muted-foreground text-xs">
            {state.method === "kiosk" ? t("clockKiosk") : t("clockQr")}
          </p>
        </div>
        <Link href={`/app/${ws.organisation.slug}/clock`} className={linkClass}>
          {t("clockOpen")}
          <ChevronRight className="size-4" aria-hidden />
        </Link>
      </CardContent>
    </Card>
  );
}

async function NextShiftsCard({ ws }: Props) {
  const t = await getTranslations("staffHome");
  const supabase = await createClient();
  const nowIso = new Date(nowMs()).toISOString();
  const { data, error } = await supabase
    .from("shifts")
    .select(
      "id, membership_id, starts_at, ends_at, role_label, changed_since_publish, published_version",
    )
    .eq("organisation_id", ws.organisation.id)
    .or(mineOrAnnouncedMine(ws.membershipId))
    .eq("status", "published")
    .gt("ends_at", nowIso)
    .order("starts_at")
    .order("id")
    .limit(10);
  if (error) return <LoadFailed />;
  // The shifts as announced (unpublished changes stay with the manager).
  const next = (data ?? [])
    .map(asAnnounced)
    .filter((x) => x.membership_id === ws.membershipId && x.ends_at > nowIso)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    .slice(0, 3);
  return (
    <Card>
      <CardHeader
        action={
          <Link href={`/app/${ws.organisation.slug}/rota/me`} className={linkClass}>
            {t("seeRota")}
            <ChevronRight className="size-4" aria-hidden />
          </Link>
        }
      >
        <CardTitle className="flex items-center gap-2">
          <CalendarDays className="text-accent-text size-5" aria-hidden />
          {t("nextShifts")}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {next.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("noNextShift")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {next.map((s) => (
              <li key={s.id} className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
                <span className="font-bold">
                  {t("nextShiftLine", {
                    day: formatDate(isoToLondonLocal(s.starts_at).slice(0, 10)),
                    start: isoToLondonLocal(s.starts_at).slice(11, 16),
                    end: isoToLondonLocal(s.ends_at).slice(11, 16),
                  })}
                </span>
                {s.role_label ? (
                  <span className="text-muted-foreground text-sm">{s.role_label}</span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

async function BriefingsCard({ ws }: Props) {
  const t = await getTranslations("staffHome");
  const supabase = await createClient();
  const base = `/app/${ws.organisation.slug}`;
  const today = londonToday();
  const [{ current }, briefings, acks] = await Promise.all([
    getCurrentProperty(ws),
    supabase
      .from("briefings")
      .select("id, title, body, requires_ack, location_id, published_at")
      .eq("organisation_id", ws.organisation.id)
      .eq("briefing_date", today)
      .is("archived_at", null)
      .order("published_at", { ascending: false })
      .limit(5),
    supabase
      .from("briefing_acknowledgements")
      .select("briefing_id, acknowledged_at")
      .eq("organisation_id", ws.organisation.id)
      .eq("user_id", ws.user.id)
      // Newest first, so the 1,000-row cap never drops today's confirmations.
      .order("acknowledged_at", { ascending: false })
      .limit(500),
  ]);
  if (briefings.error || acks.error) return <LoadFailed />;
  const acked = new Map((acks.data ?? []).map((a) => [a.briefing_id, a.acknowledged_at]));
  const todays = (briefings.data ?? [])
    .filter((b) => !current || !b.location_id || b.location_id === current.id)
    // Briefings still to acknowledge first.
    .sort(
      (a, b) =>
        Number(a.requires_ack && acked.has(a.id)) - Number(b.requires_ack && acked.has(b.id)),
    );
  const toAck = todays.filter((b) => b.requires_ack && !acked.has(b.id)).length;
  return (
    <section aria-labelledby="home-briefing" className="flex flex-col gap-3">
      <h2 id="home-briefing" className="flex flex-wrap items-center gap-2 text-xl font-bold">
        <Megaphone className="text-accent-text size-5" aria-hidden />
        {t("briefingTitle")}
        {toAck ? <Badge tone="warning">{t("toAcknowledge", { count: toAck })}</Badge> : null}
      </h2>
      {todays.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t("noBriefing")}</p>
      ) : (
        todays.map((b) => (
          <Card key={b.id}>
            <CardHeader>
              <CardTitle>
                <Link href={`${base}/briefings/${b.id}`} className="hover:underline">
                  {b.title}
                </Link>
              </CardTitle>
              <p className="text-muted-foreground text-xs">{formatDateTime(b.published_at)}</p>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <RichText text={b.body} />
              {b.requires_ack ? (
                <BriefingAck
                  orgSlug={ws.organisation.slug}
                  briefingId={b.id}
                  acknowledgedAt={acked.get(b.id) ?? null}
                />
              ) : null}
            </CardContent>
          </Card>
        ))
      )}
    </section>
  );
}

async function MyTasksCard({ ws }: Props) {
  const t = await getTranslations("staffHome");
  const supabase = await createClient();
  const base = `/app/${ws.organisation.slug}`;
  const nowIso = new Date(nowMs()).toISOString();
  const { data, error } = await supabase
    .from("tasks")
    .select("id, title, due_at, priority")
    .eq("organisation_id", ws.organisation.id)
    // Mine, or anyone in my role (as on the Tasks page).
    .or(`assignee_id.eq.${ws.user.id},assigned_role_id.eq.${ws.role.id}`)
    .eq("status", "open")
    .order("due_at", { ascending: true, nullsFirst: false })
    .order("id")
    .limit(5);
  if (error) return <LoadFailed />;
  return (
    <Card className="h-full">
      <CardHeader
        action={
          <Link href={`${base}/tasks`} className={linkClass}>
            {t("seeAll")}
          </Link>
        }
      >
        <CardTitle className="flex items-center gap-2">
          <SquareCheckBig className="text-accent-text size-5" aria-hidden />
          {t("myTasks")}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {(data ?? []).length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("noTasks")}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {(data ?? []).map((task) => (
              <li key={task.id}>
                <Link
                  href={`${base}/tasks/${task.id}`}
                  className="hover:bg-surface-muted -mx-2 flex min-h-11 items-center gap-2 rounded-md px-2 py-1.5"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{task.title}</span>
                    {task.due_at ? (
                      <span className="text-muted-foreground text-xs">
                        {t("due", { time: formatDateTime(task.due_at) })}
                      </span>
                    ) : null}
                  </span>
                  {task.due_at && task.due_at < nowIso ? (
                    <Badge tone="danger">{t("overdue")}</Badge>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function TileLink({
  href,
  icon: Icon,
  tone,
  title,
  detail,
}: {
  href: string;
  icon: typeof ClipboardCheck;
  tone: "primary" | "warning";
  title: string;
  detail: string;
}) {
  return (
    <Link
      href={href}
      className="border-border bg-surface hover:bg-surface-muted flex h-full min-h-11 items-center gap-4 rounded-[20px] border p-5"
    >
      <span
        className={
          tone === "warning"
            ? "bg-warning/12 flex size-12 shrink-0 items-center justify-center rounded-full"
            : "bg-primary/10 flex size-12 shrink-0 items-center justify-center rounded-full"
        }
      >
        <Icon
          className={tone === "warning" ? "text-warning size-6" : "text-primary size-6"}
          aria-hidden
        />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="text-muted-foreground text-sm">{detail}</span>
      </span>
      <ChevronRight className="text-muted-foreground size-4" aria-hidden />
    </Link>
  );
}

async function MyRequestsCard({ ws }: Props) {
  const t = await getTranslations("staffHome");
  const supabase = await createClient();
  const today = londonToday();
  const [leave, availability] = await Promise.all([
    supabase
      .from("leave_requests")
      .select("id, status, starts_on, ends_on, recorded_by")
      .eq("organisation_id", ws.organisation.id)
      .eq("membership_id", ws.membershipId)
      .is("recorded_by", null)
      .gte("ends_on", today)
      .order("starts_on")
      .order("id")
      .limit(100),
    supabase
      .from("availability")
      .select("id, status")
      .eq("organisation_id", ws.organisation.id)
      .eq("membership_id", ws.membershipId)
      .order("id")
      .limit(100),
  ]);
  if (leave.error || availability.error) return <LoadFailed />;
  const s = requestSummary(leave.data ?? [], availability.data ?? [], today);
  const detail = [
    s.waiting ? t("requestsWaiting", { count: s.waiting }) : t("requestsNoneWaiting"),
    s.nextLeave ? t("requestsNextLeave", { date: formatDate(s.nextLeave) }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <TileLink
      href={`/app/${ws.organisation.slug}/requests`}
      icon={CalendarClock}
      tone="primary"
      title={t("myRequests")}
      detail={detail}
    />
  );
}

async function ChecksCard({ ws }: Props) {
  const t = await getTranslations("staffHome");
  const supabase = await createClient();
  const [{ current }, { data, error }] = await Promise.all([
    getCurrentProperty(ws),
    supabase.rpc("todays_checklists", { p_organisation_id: ws.organisation.id }),
  ]);
  if (error) return <LoadFailed />;
  const rows = (data ?? []).filter((r) => !current || r.location_id === current.id);
  const left = rows.filter((r) => r.run_status !== "completed").length;
  return (
    <TileLink
      href={`/app/${ws.organisation.slug}/checklists`}
      icon={ClipboardCheck}
      tone="primary"
      title={t("checksTitle")}
      detail={
        rows.length === 0
          ? t("noChecks")
          : left === 0
            ? t("checksDone")
            : t("checksLeft", { count: left })
      }
    />
  );
}

async function ProceduresCard({ ws }: Props) {
  const t = await getTranslations("staffHome");
  const supabase = await createClient();
  const base = `/app/${ws.organisation.slug}`;
  const [{ current }, versions, docs] = await Promise.all([
    getCurrentProperty(ws),
    supabase
      .from("sop_versions")
      .select("id, status, target_role_ids, target_location_ids")
      .eq("organisation_id", ws.organisation.id)
      .eq("status", "published")
      .order("id")
      .limit(1000),
    supabase
      .from("sop_documents")
      .select("id, title, current_version_id, archived_at")
      .eq("organisation_id", ws.organisation.id)
      .is("archived_at", null)
      .order("title")
      .order("id")
      .limit(1000),
  ]);
  if (versions.error || docs.error) return <LoadFailed />;
  const list = proceduresForPerson(docs.data ?? [], versions.data ?? [], {
    roleId: ws.role.id,
    locationIds: current ? [current.id] : [...ws.assignedLocationIds],
    allLocations: ws.permissions.has("locations.access_all") && !current,
  });
  return (
    <Card className="h-full">
      <CardHeader
        action={
          <Link href={`${base}/sops`} className={linkClass}>
            {t("seeAll")}
          </Link>
        }
      >
        <CardTitle className="flex items-center gap-2">
          <BookOpen className="text-accent-text size-5" aria-hidden />
          {t("procedures")}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {list.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("noProcedures")}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {list.slice(0, 5).map((d) => (
              <li key={d.id}>
                <Link
                  href={`${base}/sops/${d.id}`}
                  className="hover:bg-surface-muted -mx-2 flex min-h-11 items-center rounded-md px-2 text-sm font-medium"
                >
                  <span className="truncate">{d.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

async function MyReportsCard({ ws }: Props) {
  const t = await getTranslations("staffHome");
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("incident_reports")
    .select("id", { count: "exact", head: true })
    .eq("organisation_id", ws.organisation.id)
    .eq("reported_by", ws.user.id)
    .neq("status", "resolved");
  if (error) return <LoadFailed />;
  return (
    <TileLink
      href={`/app/${ws.organisation.slug}/issues`}
      icon={TriangleAlert}
      tone="warning"
      title={t("myReports")}
      detail={t("openReports", { count: count ?? 0 })}
    />
  );
}

async function WaitingCard({ ws }: Props) {
  const t = await getTranslations("staffHome");
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("waitingForYou")}</CardTitle>
      </CardHeader>
      <CardContent>
        <ActionList
          ws={ws}
          limit={6}
          exclude={ws.enabledModules.has("briefings") ? ["briefing_unread"] : []}
        />
      </CardContent>
    </Card>
  );
}

export const STAFF_CARD_COMPONENTS: Record<StaffCardKey, (p: Props) => Promise<React.ReactNode>> = {
  report_issue: ReportIssueCard,
  clock: ClockCard,
  next_shifts: NextShiftsCard,
  briefings: BriefingsCard,
  my_tasks: MyTasksCard,
  my_requests: MyRequestsCard,
  checks: ChecksCard,
  procedures: ProceduresCard,
  my_reports: MyReportsCard,
  waiting: WaitingCard,
};
