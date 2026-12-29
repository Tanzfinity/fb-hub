import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { listTeam } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { addDays, formatDate, formatDateTime, londonToday, nowMs } from "@/core/time";
import { formatPence } from "@/core/money";
import { parseWeek } from "@/modules/rota/week";
import { addRotaComment, deleteRotaComment, saveWeekPlan } from "@/modules/rota/calendar-actions";
import { suggestedHours } from "@/modules/rota/forecast";
import { loadDailyCovers, loadForecastMeals } from "@/modules/rota/calendar";
import { coversWholeProperty } from "@/modules/rota/scope";
import { TableScroll } from "@/components/ui/table-scroll";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHead,
} from "@/components/ui/data-table";
import { PmsWeekFigures } from "@/modules/pms/components/pms-week-figures";
import { getFigures, type PmsDailyFigures } from "@/modules/pms/queries";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("rota.weekPlan");
  return { title: t("title") };
}

const pounds = (pence: number | null | undefined) =>
  pence === null || pence === undefined ? "" : (pence / 100).toFixed(2);

/**
 * A week's plan at a property: labour budget, demand forecast (typed in by the
 * manager, never fetched from anywhere), and comments on each day. Managers only.
 */
export default async function WeekPlanPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/rota/week-plan">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "rota");
  if (!can(ws, "rota.manage")) notFound();
  const t = await getTranslations("rota.weekPlan");
  const tr = await getTranslations("rota");
  const tw = await getTranslations("rota.weekdays");
  const { current } = await getCurrentProperty(ws);
  if (!current)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} />
        <Alert tone="info">{tr("noProperty")}</Alert>
      </div>
    );
  const monday = parseWeek(sp.week, londonToday());
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const base = `/app/${ws.organisation.slug}/rota`;
  const slug = ws.organisation.slug;
  const supabase = await createClient();
  const org = ws.organisation.id;
  // Budgets and the forecast cover the whole property. Someone who runs one department sees the
  // covers only, and comments about their own people.
  const whole = coversWholeProperty(ws, current.id);
  const td = await getTranslations("rota.departmentLimits");
  const pmsOn = ws.enabledModules.has("pms") && can(ws, "pms.view");
  const [budget, forecasts, comments, events, settings, lock, team, pms, meals, dailyCovers, mine] =
    await Promise.all([
      loaded(
        supabase
          .from("rota_budgets")
          .select("hours_budget, cost_budget_pence, updated_at")
          .eq("organisation_id", org)
          .eq("location_id", current.id)
          .eq("week_start", monday)
          .maybeSingle(),
      ),
      loaded(
        supabase
          .from("rota_forecasts")
          .select("day, covers, sales_pence, note")
          .eq("organisation_id", org)
          .eq("location_id", current.id)
          .gte("day", monday)
          .lte("day", days[6]),
      ),
      supabase
        .from("rota_comments")
        .select("id, day, membership_id, body, author_id, created_at")
        .eq("organisation_id", org)
        .eq("location_id", current.id)
        .gte("day", monday)
        .lte("day", days[6])
        .order("created_at"),
      loaded(
        supabase
          .from("rota_events")
          .select("kind, name, starts_on, ends_on")
          .eq("organisation_id", org)
          .eq("location_id", current.id)
          .lte("starts_on", days[6])
          .gte("ends_on", monday),
      ),
      loaded(
        supabase
          .from("rota_settings")
          .select("covers_per_labour_hour")
          .eq("organisation_id", org)
          .maybeSingle(),
      ),
      loaded(
        supabase
          .from("rota_week_locks")
          .select("locked_at")
          .eq("organisation_id", org)
          .eq("location_id", current.id)
          .eq("week_start", monday)
          .maybeSingle(),
      ),
      listTeam(ws),
      // Hotel figures for the week, read-only beside the forecast (same round trip).
      pmsOn
        ? getFigures(org, [current.id], monday, days[6]).then(
            (rows) => ({ rows, failed: false }),
            () => ({ rows: [] as PmsDailyFigures[], failed: true }),
          )
        : Promise.resolve(null),
      // The boxes below save over what is stored, so they never open empty after a failed read.
      loadForecastMeals(org, current.id, monday, days[6]).then((m) => {
        if (!m) throw new Error("The meal forecast could not be loaded");
        return m;
      }),
      whole ? null : loadDailyCovers(supabase, ws, current.id, monday, days[6]),
      whole
        ? null
        : supabase
            .from("employee_assignments")
            .select("membership_id")
            .eq("organisation_id", org)
            .in("department_id", [...ws.departmentIds]),
    ]);
  const myPeople = new Set((mine?.data ?? []).map((a) => a.membership_id));
  const about = whole ? team : team.filter((p) => myPeople.has(p.membershipId));
  const coversOn = new Map((dailyCovers?.data ?? []).map((f) => [f.day, f.covers]));
  const fc = new Map((forecasts.data ?? []).map((f) => [f.day, f]));
  const names = new Map(team.map((p) => [p.membershipId, p.name]));
  const authors = new Map(team.map((p) => [p.userId, p.name]));
  const ratio = settings.data?.covers_per_labour_hour ?? null;
  const dayName = (d: string) =>
    `${tw(String(((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1))} ${formatDate(d)}`;
  const link = (w: string) => `${base}/week-plan?week=${w}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        back={{ href: `${base}?week=${monday}`, label: tr("backToRota") }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="secondary" size="icon">
          <Link href={link(addDays(monday, -7))} aria-label={tr("previousWeek")}>
            <ChevronLeft aria-hidden />
          </Link>
        </Button>
        <p className="font-semibold">
          {tr("weekOf", { start: formatDate(monday), end: formatDate(days[6]) })}
        </p>
        <Button asChild variant="secondary" size="icon">
          <Link href={link(addDays(monday, 7))} aria-label={tr("nextWeek")}>
            <ChevronRight aria-hidden />
          </Link>
        </Button>
        {lock.data ? <Badge tone="warning">{t("locked")}</Badge> : null}
      </div>
      {(events.data ?? []).length ? (
        <ul className="flex flex-wrap gap-x-5 gap-y-1">
          {(events.data ?? []).map((e, i) => (
            <li key={i}>
              <Badge tone={e.kind === "blackout" ? "danger" : "info"}>
                {e.kind === "blackout" ? t("blackout", { name: e.name }) : e.name}
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}

      {whole ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("planTitle")}</CardTitle>
            <CardDescription>{t("planHint")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={saveWeekPlan}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="locationId" value={current.id} />
              <input type="hidden" name="week" value={monday} />
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="hours-budget">{t("hoursBudget")}</Label>
                  <Input
                    id="hours-budget"
                    name="hoursBudget"
                    type="number"
                    min="0"
                    step="0.5"
                    defaultValue={budget.data?.hours_budget ?? ""}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="cost-budget">{t("costBudget")}</Label>
                  <Input
                    id="cost-budget"
                    name="costBudget"
                    inputMode="decimal"
                    placeholder="0.00"
                    defaultValue={pounds(budget.data?.cost_budget_pence)}
                  />
                </div>
              </div>
              <TableScroll>
                <Table className="min-w-[820px]">
                  <caption className="sr-only">{t("forecastTitle")}</caption>
                  <TableHeader>
                    <tr>
                      <TableHead>{t("day")}</TableHead>
                      <TableHead>{t("covers")}</TableHead>
                      <TableHead>{t("meals.breakfast")}</TableHead>
                      <TableHead>{t("meals.lunch")}</TableHead>
                      <TableHead>{t("meals.dinner")}</TableHead>
                      <TableHead>{t("sales")}</TableHead>
                      <TableHead>{t("note")}</TableHead>
                      <TableHead className="text-right">{t("suggested")}</TableHead>
                    </tr>
                  </TableHeader>
                  <TableBody>
                    {days.map((d) => {
                      const f = fc.get(d);
                      const m = meals.get(d);
                      const suggest = suggestedHours(f?.covers ?? null, ratio);
                      return (
                        <TableRow key={d}>
                          <TableRowHead className="font-semibold whitespace-nowrap">
                            {dayName(d)}
                          </TableRowHead>
                          <TableCell>
                            <Input
                              name={`covers_${d}`}
                              type="number"
                              min="0"
                              aria-label={t("coversFor", { day: dayName(d) })}
                              defaultValue={f?.covers ?? ""}
                              className="w-24"
                            />
                          </TableCell>
                          {(["breakfast", "lunch", "dinner"] as const).map((meal) => (
                            <TableCell key={meal}>
                              <Input
                                name={`${meal}_${d}`}
                                type="number"
                                min="0"
                                aria-label={t("mealFor", {
                                  meal: t(`meals.${meal}`),
                                  day: dayName(d),
                                })}
                                defaultValue={m?.[`${meal}_covers`] ?? ""}
                                className="w-20"
                              />
                            </TableCell>
                          ))}
                          <TableCell>
                            <Input
                              name={`sales_${d}`}
                              inputMode="decimal"
                              aria-label={t("salesFor", { day: dayName(d) })}
                              defaultValue={pounds(f?.sales_pence)}
                              className="w-28"
                            />
                          </TableCell>
                          <TableCell>
                            <Input
                              name={`note_${d}`}
                              maxLength={200}
                              aria-label={t("noteFor", { day: dayName(d) })}
                              defaultValue={f?.note ?? ""}
                            />
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {suggest === null ? "–" : t("hours", { n: suggest })}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableScroll>
              <p className="text-muted-foreground text-sm">
                {ratio ? t("ratioUsed", { n: ratio }) : t("noRatio")}
              </p>
              <SubmitButton className="self-start">{t("save")}</SubmitButton>
            </ActionForm>
            {budget.data?.cost_budget_pence ? (
              <p className="text-muted-foreground mt-3 text-sm">
                {t("costBudgetNow", { amount: formatPence(budget.data.cost_budget_pence) })}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{td("coversTitle")}</CardTitle>
            <CardDescription>{td("weekPlan")}</CardDescription>
          </CardHeader>
          <CardContent>
            {dailyCovers?.error ? (
              <Alert tone="danger">{td("coversError")}</Alert>
            ) : (
              <dl className="divide-border flex flex-col divide-y">
                {days.map((d) => (
                  <div key={d} className="flex min-h-11 items-center justify-between gap-4">
                    <dt className="font-semibold">{dayName(d)}</dt>
                    <dd className="tabular-nums">{coversOn.get(d) ?? td("coversNone")}</dd>
                  </div>
                ))}
              </dl>
            )}
          </CardContent>
        </Card>
      )}

      {pms?.failed ? <Alert tone="warning">{t("pmsLoadFailed")}</Alert> : null}
      {pms && !pms.failed ? (
        <PmsWeekFigures
          days={days.map((d) => ({ date: d, label: dayName(d) }))}
          figures={pms.rows}
          now={nowMs()}
        />
      ) : null}

      <Card id="comments" className="scroll-mt-24">
        <CardHeader>
          <CardTitle>{t("commentsTitle")}</CardTitle>
          <CardDescription>{t("commentsHint")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {whole ? null : <p className="text-muted-foreground text-sm">{td("comments")}</p>}
          {comments.error ? (
            <Alert tone="danger">{td("loadError")}</Alert>
          ) : (comments.data ?? []).length ? (
            <ul className="divide-border flex flex-col divide-y">
              {(comments.data ?? []).map((c) => (
                <li key={c.id} className="py-3 first:pt-0">
                  <p className="text-muted-foreground text-sm">
                    {dayName(c.day)}
                    {c.membership_id
                      ? ` · ${names.get(c.membership_id) ?? tr("someone")}`
                      : ""} · {authors.get(c.author_id) ?? tr("someone")} ·{" "}
                    {formatDateTime(c.created_at)}
                  </p>
                  <p className="whitespace-pre-wrap">{c.body}</p>
                  {c.author_id === ws.user.id ? (
                    <ActionForm action={deleteRotaComment} hideSuccess className="mt-1 gap-0">
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="commentId" value={c.id} />
                      <SubmitButton size="md" variant="ghost" className="self-start">
                        {t("deleteComment")}
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">{t("noComments")}</p>
          )}
          <ActionForm action={addRotaComment} className="grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="orgSlug" value={slug} />
            <input type="hidden" name="locationId" value={current.id} />
            <div className="flex flex-col gap-1">
              <Label htmlFor="comment-day">{t("day")}</Label>
              <Select id="comment-day" name="day" defaultValue={days[0]}>
                {days.map((d) => (
                  <option key={d} value={d}>
                    {dayName(d)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="comment-person">{t("about")}</Label>
              {mine?.error ? <Alert tone="warning">{t("aboutFailed")}</Alert> : null}
              <Select id="comment-person" name="membershipId" defaultValue="">
                <option value="">{t("aboutDay")}</option>
                {about.map((p) => (
                  <option key={p.membershipId} value={p.membershipId}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-col gap-1 sm:col-span-2">
              <Label htmlFor="comment-body">{t("comment")}</Label>
              <Textarea id="comment-body" name="body" required maxLength={500} rows={2} />
            </div>
            <SubmitButton variant="secondary" className="self-start">
              {t("addComment")}
            </SubmitButton>
          </ActionForm>
          <p className="text-muted-foreground text-sm">{t("commentsPrivacy")}</p>
        </CardContent>
      </Card>
    </div>
  );
}
