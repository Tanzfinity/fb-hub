import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { listTeam } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { isoToLondonLocal } from "@/core/time";
import { deleteShift } from "@/modules/rota/actions";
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
        "id, location_id, membership_id, department_id, starts_at, ends_at, break_minutes, role_label, notes, status",
      )
      .eq("id", shiftId)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle(),
    listTeam(ws),
  ]);
  if (!shift) notFound();

  const { data: departments } = await supabase
    .from("departments")
    .select("id, name")
    .eq("organisation_id", ws.organisation.id)
    .eq("location_id", shift.location_id)
    .is("archived_at", null)
    .order("name");

  const shiftDay = isoToLondonLocal(shift.starts_at).slice(0, 10);
  const monday = mondayOf(shiftDay);
  const backWeek = parseWeek(sp.week, monday);
  const base = `/app/${ws.organisation.slug}/rota`;
  const people = team
    .filter(
      (m) => m.locationIds.includes(shift.location_id) || m.membershipId === shift.membership_id,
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
            departments={departments ?? []}
            shift={shift}
          />
          {shift.status === "published" ? (
            <p className="text-muted-foreground mt-4 text-sm">{t("editPublishedHint")}</p>
          ) : null}
        </CardContent>
      </Card>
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
