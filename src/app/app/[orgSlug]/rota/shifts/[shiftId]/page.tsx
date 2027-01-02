import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { listTeam } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { isoToLondonLocal } from "@/core/time";
import { deleteShift } from "@/modules/rota/actions";
import { candidateContext, goneFromTeam, managerScope } from "@/modules/rota/data";
import { rankCandidates } from "@/modules/rota/planning";
import { worksBeyond } from "@/modules/rota/visitors-away";
import { assignShift } from "@/modules/rota/planning-actions";
import { ShiftForm } from "@/modules/rota/components/shift-form";
import { mondayOf, parseWeek, weekDays } from "@/modules/rota/week";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("rota");
  return { title: t("editShift") };
}

/** Change or remove one shift (managers only). */
export default async function ShiftPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/rota/shifts/[shiftId]">) {
  const { orgSlug, shiftId } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "rota");
  if (!can(ws, "rota.manage") || !uuidSchema.safeParse(shiftId).success) notFound();
  const t = await getTranslations("rota");
  const supabase = await createClient();

  const [{ data: shift }, team] = await Promise.all([
    loaded(
      supabase
        .from("shifts")
        .select(
          "id, location_id, membership_id, department_id, starts_at, ends_at, break_minutes, break_start, role_label, notes, status, is_training, changed_since_publish, required_skill_id",
        )
        .eq("id", shiftId)
        .eq("organisation_id", ws.organisation.id)
        .maybeSingle(),
    ),
    listTeam(ws),
  ]);
  if (!shift) notFound();

  const shiftDay = isoToLondonLocal(shift.starts_at).slice(0, 10);
  const monday = mondayOf(shiftDay);
  const [{ data: departments }, { data: assignments }, ctx] = await Promise.all([
    loaded(
      supabase
        .from("departments")
        .select("id, name")
        .eq("organisation_id", ws.organisation.id)
        .eq("location_id", shift.location_id)
        .is("archived_at", null)
        .order("name"),
    ),
    loaded(
      supabase
        .from("employee_assignments")
        .select("membership_id, department_id")
        .eq("organisation_id", ws.organisation.id)
        .eq("location_id", shift.location_id),
    ),
    shift.membership_id ? Promise.resolve(null) : candidateContext(ws, shift.location_id, monday),
  ]);
  const tb = await getTranslations("rota.blockers");
  // A department manager plans only their departments and names only their team.
  const scope = managerScope(
    ws,
    (assignments ?? []).filter((a) => a.membership_id === ws.membershipId),
  );
  const deptsOf = (id: string) =>
    (assignments ?? []).filter((a) => a.membership_id === id).map((a) => a.department_id);
  const inTeam = (id: string) => {
    const mine = deptsOf(id);
    if (scope.all) return true;
    return (
      id === shift.membership_id ||
      mine.some((d) => d !== null && scope.departmentIds.includes(d)) ||
      (shift.department_id !== null && mine.includes(null))
    );
  };
  const canStaff = (id: string) => {
    const mine = deptsOf(id);
    return (
      !shift.department_id || mine.includes(null) || mine.includes(shift.department_id) || scope.all
    );
  };
  const suggestions = ctx
    ? rankCandidates({
        ...ctx,
        shift: {
          id: shift.id,
          startsAt: shift.starts_at,
          endsAt: shift.ends_at,
          breakMinutes: shift.break_minutes,
        },
        people: ctx.people.map((p) => p.membershipId).filter((id) => inTeam(id) && canStaff(id)),
      })
    : [];
  const suggested = new Set(suggestions.map((c) => c.membershipId));
  const hoursElsewhere = team.some(
    (m) => suggested.has(m.membershipId) && worksBeyond(ws, m.locationIds),
  );
  const nameOf = new Map(team.map((m) => [m.membershipId, m.name]));
  const backWeek = parseWeek(sp.week, monday);
  const base = `/app/${ws.organisation.slug}/rota`;
  // Whoever has the shift now, also when they left: the form must not show somebody else.
  const gone =
    shift.membership_id && !team.some((m) => m.membershipId === shift.membership_id)
      ? await goneFromTeam(supabase, ws.organisation.id, [shift.membership_id])
      : [];
  const people: { membershipId: string; name: string }[] = team
    .filter(
      (m) =>
        (m.locationIds.includes(shift.location_id) && inTeam(m.membershipId)) ||
        m.membershipId === shift.membership_id,
    )
    .map((m): { membershipId: string; name: string } => m)
    .concat(gone)
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={shift.status === "draft" ? t("draft") : t("publishedBadge")}
        title={t("editShift")}
        back={{ href: `${base}?week=${backWeek}`, label: t("backToRota") }}
      />
      <Card>
        <CardContent className="pt-6">
          <ShiftForm
            orgSlug={ws.organisation.slug}
            locationId={shift.location_id}
            days={weekDays(monday)}
            people={people}
            departments={(departments ?? []).filter(
              (d) => scope.all || scope.departmentIds.includes(d.id),
            )}
            requireDepartment={!scope.all}
            shift={shift}
          />
          {shift.status === "published" ? (
            <p className="text-muted-foreground mt-4 text-sm">{t("editPublishedHint")}</p>
          ) : null}
        </CardContent>
      </Card>
      {suggestions.length ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("suggest.title")}</CardTitle>
            <CardDescription>{t("suggest.hint")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {ctx?.awayFailed ? <Alert tone="warning">{t("visitorsAwayFailed")}</Alert> : null}
            {hoursElsewhere ? <p className="text-sm">{t("hoursElsewhere")}</p> : null}
            <ul className="divide-border flex flex-col divide-y">
              {suggestions.map((c) => (
                <li
                  key={c.membershipId}
                  className="flex flex-wrap items-center justify-between gap-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="font-semibold">{nameOf.get(c.membershipId)}</p>
                    <p className="text-muted-foreground text-sm">
                      {c.contractedHours
                        ? t("hoursOf", { n: c.weekHours, of: Number(c.contractedHours) })
                        : t("hours", { n: c.weekHours })}
                    </p>
                    <p className={cn("font-semibold", c.blockers.length && "text-(--danger-text)")}>
                      {c.blockers.length ? c.blockers.map((b) => tb(b)).join(" · ") : tb("free")}
                    </p>
                  </div>
                  <ActionForm action={assignShift}>
                    <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
                    <input type="hidden" name="shiftId" value={shift.id} />
                    <input type="hidden" name="membershipId" value={c.membershipId} />
                    <SubmitButton size="md" variant="secondary">
                      {t("suggest.assign", { name: nameOf.get(c.membershipId) ?? "" })}
                    </SubmitButton>
                  </ActionForm>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>{t("deleteShift")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ActionForm action={deleteShift}>
            <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
            <input type="hidden" name="shiftId" value={shift.id} />
            <input type="hidden" name="week" value={backWeek} />
            <SubmitButton variant="destructive" size="md" className="self-start">
              {t("deleteShift")}
            </SubmitButton>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
