import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import {
  CalendarDays,
  ChevronRight,
  Clock,
  ClipboardCheck,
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

/**
 * The phone-first home for frontline staff: today's briefing, one tap to report
 * an issue, their own tasks and checks, and anything waiting for them.
 * Every query runs under the person's own RLS.
 */
export async function StaffHome({ ws, greeting }: { ws: Workspace; greeting: React.ReactNode }) {
  const t = await getTranslations("staffHome");
  const base = `/app/${ws.organisation.slug}`;
  const m = ws.enabledModules;
  const today = londonToday();
  const nowIso = new Date(nowMs()).toISOString();
  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);

  const [briefings, myAcks, tasks, checks, myReports, nextShift, clock] = await Promise.all([
    m.has("briefings")
      ? supabase
          .from("briefings")
          .select("id, title, body, requires_ack, location_id, published_at")
          .eq("organisation_id", ws.organisation.id)
          .eq("briefing_date", today)
          .is("archived_at", null)
          .order("published_at", { ascending: false })
          .limit(5)
      : Promise.resolve({ data: [] as never[] }),
    m.has("briefings")
      ? supabase
          .from("briefing_acknowledgements")
          .select("briefing_id, acknowledged_at")
          .eq("organisation_id", ws.organisation.id)
          .eq("user_id", ws.user.id)
          // Newest first, so the 1,000-row cap never drops today's confirmations.
          .order("acknowledged_at", { ascending: false })
          .limit(500)
      : Promise.resolve({ data: [] as never[] }),
    m.has("tasks")
      ? supabase
          .from("tasks")
          .select("id, title, due_at, priority")
          .eq("organisation_id", ws.organisation.id)
          // Mine, or anyone in my role (as on the Tasks page).
          .or(`assignee_id.eq.${ws.user.id},assigned_role_id.eq.${ws.role.id}`)
          .eq("status", "open")
          .order("due_at", { ascending: true, nullsFirst: false })
          .limit(5)
      : Promise.resolve({ data: [] as never[] }),
    m.has("daily_operations")
      ? supabase.rpc("todays_checklists", { p_organisation_id: ws.organisation.id })
      : Promise.resolve({ data: [] as never[] }),
    m.has("incidents")
      ? supabase
          .from("incident_reports")
          .select("id", { count: "exact", head: true })
          .eq("organisation_id", ws.organisation.id)
          .eq("reported_by", ws.user.id)
          .neq("status", "resolved")
      : Promise.resolve({ count: 0 }),
    m.has("rota")
      ? supabase
          .from("shifts")
          .select(
            "id, membership_id, starts_at, ends_at, role_label, changed_since_publish, published_version",
          )
          .eq("organisation_id", ws.organisation.id)
          .or(mineOrAnnouncedMine(ws.membershipId))
          .eq("status", "published")
          .gt("ends_at", nowIso)
          .order("starts_at")
          .limit(5)
      : Promise.resolve({ data: [] as never[] }),
    m.has("time_attendance") && can(ws, "time.clock") && current
      ? supabase.rpc("clock_status", { p_org: ws.organisation.id, p_location: current.id })
      : Promise.resolve({ data: null }),
  ]);
  const clockState = clock.data as {
    state: "in" | "break" | "out";
    clock_in_at?: string;
    configured: boolean;
    method: string | null;
  } | null;

  // The next shift as announced (unpublished changes stay with the manager).
  const next = (nextShift.data ?? [])
    .map(asAnnounced)
    .filter((x) => x.membership_id === ws.membershipId && x.ends_at > nowIso)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
  const acked = new Map((myAcks.data ?? []).map((a) => [a.briefing_id, a.acknowledged_at]));
  const todaysBriefings = (briefings.data ?? []).filter(
    (b) => !current || !b.location_id || b.location_id === current.id,
  );
  const checkRows = (checks.data ?? []).filter((r) => !current || r.location_id === current.id);
  const checksLeft = checkRows.filter((r) => r.run_status !== "completed").length;
  // A failed query must not read as "nothing to do".
  const loadFailed = [briefings, myAcks, tasks, checks, nextShift].some(
    (r) => "error" in r && r.error,
  );

  return (
    <div className="flex flex-col gap-6">
      {greeting}
      {loadFailed ? <Alert tone="warning">{t("loadFailed")}</Alert> : null}

      {m.has("incidents") && can(ws, "incidents.report") ? (
        <Button
          asChild
          size="lg"
          variant="accent"
          className="h-14 w-full text-base sm:w-auto sm:self-start"
        >
          <Link href={`${base}/issues/new`}>
            <TriangleAlert aria-hidden />
            {t("reportIssue")}
          </Link>
        </Button>
      ) : null}

      {clockState?.configured ? (
        <Card className={clockState.state === "out" ? "" : "border-success/40"}>
          <CardContent className="flex items-center gap-4 pt-6">
            <Clock className="text-accent-text size-6 shrink-0" aria-hidden />
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold">{t("clockTitle")}</h2>
              <p className="text-lg font-bold">
                {clockState.state === "out"
                  ? t("clockOut")
                  : clockState.state === "break"
                    ? t("clockBreak")
                    : t("clockIn", {
                        since: isoToLondonLocal(clockState.clock_in_at ?? "").slice(11, 16),
                      })}
              </p>
              <p className="text-muted-foreground text-xs">
                {clockState.method === "kiosk" ? t("clockKiosk") : t("clockQr")}
              </p>
            </div>
            <Link
              href={`${base}/clock`}
              className="text-primary flex shrink-0 items-center gap-1 text-sm font-semibold hover:underline"
            >
              {t("clockOpen")}
              <ChevronRight className="size-4" aria-hidden />
            </Link>
          </CardContent>
        </Card>
      ) : null}

      {m.has("rota") ? (
        <Card>
          <CardContent className="flex items-center gap-4 pt-6">
            <CalendarDays className="text-accent-text size-6 shrink-0" aria-hidden />
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold">{t("nextShift")}</h2>
              {next ? (
                <p className="text-lg font-bold tabular-nums">
                  {t("nextShiftLine", {
                    day: formatDate(isoToLondonLocal(next.starts_at).slice(0, 10)),
                    start: isoToLondonLocal(next.starts_at).slice(11, 16),
                    end: isoToLondonLocal(next.ends_at).slice(11, 16),
                  })}
                  {next.role_label ? (
                    <span className="text-muted-foreground text-sm font-normal">
                      {" "}
                      · {next.role_label}
                    </span>
                  ) : null}
                </p>
              ) : (
                <p className="text-muted-foreground text-sm">{t("noNextShift")}</p>
              )}
            </div>
            <Link
              href={`${base}/rota/me`}
              className="text-primary flex shrink-0 items-center gap-1 text-sm font-semibold hover:underline"
            >
              {t("seeRota")}
              <ChevronRight className="size-4" aria-hidden />
            </Link>
          </CardContent>
        </Card>
      ) : null}

      {m.has("briefings") ? (
        <section aria-labelledby="home-briefing" className="flex flex-col gap-3">
          <h2 id="home-briefing" className="flex items-center gap-2 text-xl font-bold">
            <Megaphone className="text-accent-text size-5" aria-hidden />
            {t("briefingTitle")}
          </h2>
          {todaysBriefings.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t("noBriefing")}</p>
          ) : (
            todaysBriefings.map((b) => (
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
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 [&>*]:min-w-0">
        {m.has("tasks") ? (
          <Card>
            <CardHeader className="flex-row items-center justify-between gap-3">
              <CardTitle className="flex items-center gap-2">
                <SquareCheckBig className="text-primary size-5" aria-hidden />
                {t("myTasks")}
              </CardTitle>
              <Link
                href={`${base}/tasks`}
                className="text-primary text-sm font-semibold hover:underline"
              >
                {t("seeAll")}
              </Link>
            </CardHeader>
            <CardContent>
              {(tasks.data ?? []).length === 0 ? (
                <p className="text-muted-foreground text-sm">{t("noTasks")}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {(tasks.data ?? []).map((task) => (
                    <li key={task.id}>
                      <Link
                        href={`${base}/tasks/${task.id}`}
                        className="hover:bg-surface-muted -mx-2 flex items-center gap-2 rounded-md px-2 py-1.5"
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
        ) : null}

        {m.has("daily_operations") ? (
          <Link
            href={`${base}/checklists`}
            className="border-border bg-surface hover:bg-surface-muted flex items-center gap-4 rounded-lg border p-5"
          >
            <span className="bg-primary/10 flex size-12 shrink-0 items-center justify-center rounded-full">
              <ClipboardCheck className="text-primary size-6" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{t("checksTitle")}</span>
              <span className="text-muted-foreground text-sm">
                {checkRows.length === 0
                  ? t("noChecks")
                  : checksLeft === 0
                    ? t("checksDone")
                    : t("checksLeft", { count: checksLeft })}
              </span>
            </span>
            <ChevronRight className="text-muted-foreground size-4" aria-hidden />
          </Link>
        ) : null}

        {m.has("incidents") ? (
          <Link
            href={`${base}/issues`}
            className="border-border bg-surface hover:bg-surface-muted flex items-center gap-4 rounded-lg border p-5"
          >
            <span className="bg-warning/12 flex size-12 shrink-0 items-center justify-center rounded-full">
              <TriangleAlert className="text-warning size-6" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{t("myReports")}</span>
              <span className="text-muted-foreground text-sm">
                {t("openReports", { count: myReports.count ?? 0 })}
              </span>
            </span>
            <ChevronRight className="text-muted-foreground size-4" aria-hidden />
          </Link>
        ) : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("waitingForYou")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ActionList ws={ws} limit={6} exclude={m.has("briefings") ? ["briefing_unread"] : []} />
        </CardContent>
      </Card>
    </div>
  );
}
