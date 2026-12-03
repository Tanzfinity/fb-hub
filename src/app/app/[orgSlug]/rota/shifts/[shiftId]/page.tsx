import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { listTeam } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { isoToLondonLocal } from "@/core/time";
import { deleteShift } from "@/modules/rota/actions";
import { candidateContext, managerScope } from "@/modules/rota/data";
import { rankCandidates } from "@/modules/rota/planning";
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
    supabase
      .from("shifts")
      .select(
        "id, location_id, membership_id, department_id, starts_at, ends_at, break_minutes, break_start, role_label, notes, status, is_training, changed_since_publish, required_skill_id",
      )
      .eq("id", shiftId)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle(),
    listTeam(ws),
  ]);
  if (!shift) notFound();

  const shiftDay = isoToLondonLocal(shift.starts_at).slice(0, 10);
  const monday = mondayOf(shiftDay);
  const [{ data: departments }, { data: assignments }, ctx] = await Promise.all([
    supabase
      .from("departments")
      .select("id, name")
      .eq("organisation_id", ws.organisation.id)
      .eq("location_id", shift.location_id)
      .is("archived_at", null)
      .order("name"),
    supabase
      .from("employee_assignments")
      .select("membership_id, department_id")
      .eq("organisation_id", ws.organisation.id)
      .eq("location_id", shift.location_id),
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
  const nameOf = new Map(team.map((m) => [m.membershipId, m.name]));
  const backWeek = parseWeek(sp.week, monday);
  const base = `/app/${ws.organisation.slug}/rota`;
  const people = team
    .filter(
      (m) =>
        (m.locationIds.includes(shift.location_id) && inTeam(m.membershipId)) ||
        m.membershipId === shift.membership_id,
    )
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <PageHeader
        eyebrow={ws.organisation.name}
        title={t("editShift")}
        back={{ href: `${base}?week=${backWeek}`, label: t("backToRota") }}
        actions={
          <Badge tone={shift.status === "draft" ? "neutral" : "success"}>
            {shift.status === "draft" ? t("draft") : t("publishedBadge")}
          </Badge>
        }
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
          <CardContent>
            <ul className="divide-border flex flex-col divide-y">
              {suggestions.map((c) => (
                <li
                  key={c.membershipId}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="font-semibold">{nameOf.get(c.membershipId)}</p>
                    <p className="text-muted-foreground text-xs">
                      {c.contractedHours
                        ? t("hoursOf", { n: c.weekHours, of: Number(c.contractedHours) })
                        : t("hours", { n: c.weekHours })}
                    </p>
                    {c.blockers.length ? (
                      <p className="mt-1 flex flex-wrap gap-1">
                        {c.blockers.map((b) => (
                          <Badge key={b} tone="warning">
                            {tb(b)}
                          </Badge>
                        ))}
                      </p>
                    ) : (
                      <Badge tone="success" className="mt-1">
                        {tb("free")}
                      </Badge>
                    )}
                  </div>
                  <ActionForm action={assignShift}>
                    <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
                    <input type="hidden" name="shiftId" value={shift.id} />
                    <input type="hidden" name="membershipId" value={c.membershipId} />
                    <SubmitButton size="sm" variant={c.blockers.length ? "secondary" : "primary"}>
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
            <SubmitButton variant="destructive" size="md">
              {t("deleteShift")}
            </SubmitButton>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
