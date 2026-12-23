import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowLeft, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { Alert, Badge } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/core/schemas";
import { staffEmails } from "@/core/staff-emails";
import { can, getAssignableRoles, getWorkspace } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import {
  deleteMember,
  reactivateMember,
  setMemberDates,
  setMemberStatus,
  updateMemberLocations,
  updateMemberPositions,
  updateMemberRole,
} from "../../actions";
import { DepartmentPicker } from "../department-picker";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.nav");
  return { title: t("people") };
}

export default async function MemberPage({
  params,
}: PageProps<"/app/[orgSlug]/settings/people/[membershipId]">) {
  const { orgSlug, membershipId } = await params;
  const workspace = await getWorkspace(orgSlug);
  if (!can(workspace, "people.manage") || !uuidSchema.safeParse(membershipId).success) notFound();
  if (membershipId === workspace.membershipId) notFound();
  const t = await getTranslations("settings.people");
  const tc = await getTranslations("common");
  const slug = workspace.organisation.slug;

  const supabase = await createClient();
  const { data: member } = await supabase
    .from("memberships")
    .select("id, user_id, role_id, status, deleted_at, starts_on, ends_on")
    .eq("id", membershipId)
    .eq("organisation_id", workspace.organisation.id)
    .maybeSingle();
  if (!member) notFound();
  if (member.deleted_at) redirect(`/app/${slug}/settings/people/deleted`);

  const [
    { data: profile },
    roles,
    { data: locations },
    { data: assignments },
    { data: departments },
    { data: positions },
    emails,
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, preferred_name")
      .eq("id", member.user_id)
      .maybeSingle(),
    getAssignableRoles(workspace),
    supabase
      .from("locations")
      .select("id, name")
      .eq("organisation_id", workspace.organisation.id)
      .is("archived_at", null)
      .order("name"),
    supabase
      .from("employee_assignments")
      .select("id, location_id, department_id, job_position_id, is_main_department")
      .eq("membership_id", member.id),
    supabase
      .from("departments")
      .select("id, name, location_id, archived_at")
      .eq("organisation_id", workspace.organisation.id)
      .order("name"),
    supabase
      .from("job_positions")
      .select("id, name, archived_at")
      .eq("organisation_id", workspace.organisation.id)
      .order("name"),
    staffEmails(workspace, [member.id]),
  ]);

  const currentRole = roles.find((r) => r.id === member.role_id);
  const canEditRole = currentRole?.assignable ?? false;
  // Per property: not there (no rows), the whole property (a row without a department),
  // or one or more departments.
  const rowsAt = (locationId: string) =>
    (assignments ?? []).filter((a) => a.location_id === locationId);
  const locationName = new Map((locations ?? []).map((l) => [l.id, l.name] as const));
  const departmentName = new Map((departments ?? []).map((d) => [d.id, d.name] as const));
  // One position per property they work at (only properties that are not archived).
  const positionRows = (assignments ?? []).filter((a) => locationName.has(a.location_id));
  const name = profile?.preferred_name || profile?.full_name || tc("unnamedColleague");
  // Left: access ended after their last day. Leaving: an end date still to come.
  const left = member.status === "suspended" && member.ends_on !== null;
  const leaving = member.status === "active" && member.ends_on !== null;

  return (
    <div className="flex flex-col gap-6">
      <Link
        href={`/app/${slug}/settings/people`}
        className="text-primary flex items-center gap-1 text-sm font-semibold hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t("backToPeople")}
      </Link>

      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-2xl font-semibold">{name}</h2>
        <Badge tone="info">{currentRole?.name}</Badge>
        {left ? (
          <Badge tone="neutral">{t("statusLeft", { date: formatDate(member.ends_on!) })}</Badge>
        ) : member.status === "suspended" ? (
          <Badge tone="danger">{t("statusSuspended")}</Badge>
        ) : leaving ? (
          <Badge tone="warning">{t("statusLeaving", { date: formatDate(member.ends_on!) })}</Badge>
        ) : null}
      </div>
      <p className="text-muted-foreground -mt-4 text-sm">
        {[
          emails.get(member.id),
          member.starts_on ? t("startedOn", { date: formatDate(member.starts_on) }) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>

      {left ? (
        <Alert tone="info">{t("leftExplainer", { date: formatDate(member.ends_on!) })}</Alert>
      ) : null}

      {!canEditRole ? <Alert tone="info">{t("cannotEditHigherRole")}</Alert> : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("roleTitle")}</CardTitle>
            <CardDescription>{t("roleDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={updateMemberRole}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="membershipId" value={member.id} />
              <Field id="member-role" label={t("role")}>
                <Select name="roleId" defaultValue={member.role_id} disabled={!canEditRole}>
                  {roles
                    .filter((r) => r.assignable || r.id === member.role_id)
                    .map((r) => (
                      <option key={r.id} value={r.id} disabled={!r.assignable}>
                        {r.name}
                      </option>
                    ))}
                </Select>
              </Field>
              {canEditRole ? (
                <SubmitButton className="self-start">{t("saveRole")}</SubmitButton>
              ) : null}
            </ActionForm>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("locationsTitle")}</CardTitle>
            <CardDescription>{t("locationsDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={updateMemberLocations}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="membershipId" value={member.id} />
              {(locations ?? []).length === 0 ? (
                <p className="text-muted-foreground text-sm">{t("noLocationsYet")}</p>
              ) : (
                <div className="grid gap-4">
                  {(locations ?? []).map((l) => {
                    const here = rowsAt(l.id);
                    const mine = here.flatMap((a) => (a.department_id ? [a.department_id] : []));
                    return (
                      <fieldset
                        key={l.id}
                        className="border-border flex flex-col gap-1 rounded-md border p-3"
                      >
                        <legend className="px-1 text-sm font-semibold">{l.name}</legend>
                        <input type="hidden" name={`assign_${l.id}`} value="1" />
                        <DepartmentPicker
                          idPrefix={`assign-${l.id}`}
                          wholeName={`whole_${l.id}`}
                          deptName={`dept_${l.id}`}
                          primaryName={`primary_${l.id}`}
                          departments={(departments ?? [])
                            .filter(
                              (d) =>
                                d.location_id === l.id &&
                                // An archived department only while they're still in it,
                                // so saving doesn't quietly remove it.
                                (!d.archived_at || mine.includes(d.id)),
                            )
                            .map((d) => ({ id: d.id, name: d.name, archived: !!d.archived_at }))}
                          initialWhole={here.some((a) => a.department_id === null)}
                          initialDepartments={mine}
                          initialPrimary={
                            here.find((a) => a.is_main_department)?.department_id ?? null
                          }
                          disabled={!canEditRole}
                        />
                      </fieldset>
                    );
                  })}
                  <p className="text-muted-foreground text-sm">{t("departmentHint")}</p>
                </div>
              )}
              {canEditRole && (locations ?? []).length > 0 ? (
                <SubmitButton className="self-start">{t("saveLocations")}</SubmitButton>
              ) : null}
            </ActionForm>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("positionsTitle")}</CardTitle>
          <CardDescription>{t("positionsDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          {positionRows.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t("positionsNeedProperty")}</p>
          ) : (
            <ActionForm action={updateMemberPositions}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="membershipId" value={member.id} />
              <div className="grid gap-4 sm:grid-cols-2">
                {positionRows.map((a) => (
                  <Field
                    key={a.id}
                    id={`position-${a.id}`}
                    label={
                      a.department_id && departmentName.has(a.department_id)
                        ? t("positionAt", {
                            property: locationName.get(a.location_id)!,
                            department: departmentName.get(a.department_id)!,
                          })
                        : locationName.get(a.location_id)!
                    }
                  >
                    <Select
                      name={`position_${a.id}`}
                      defaultValue={a.job_position_id ?? ""}
                      disabled={!canEditRole}
                    >
                      <option value="">{t("noPosition")}</option>
                      {(positions ?? [])
                        // An archived position only while they still hold it.
                        .filter((p) => !p.archived_at || p.id === a.job_position_id)
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.archived_at ? t("positionArchived", { name: p.name }) : p.name}
                          </option>
                        ))}
                    </Select>
                  </Field>
                ))}
              </div>
              {canEditRole ? (
                <SubmitButton className="self-start">{t("savePositions")}</SubmitButton>
              ) : null}
            </ActionForm>
          )}
        </CardContent>
      </Card>

      {canEditRole ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("datesTitle")}</CardTitle>
            <CardDescription>{t("datesDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={setMemberDates}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="membershipId" value={member.id} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="member-starts-on" label={t("startDate")}>
                  <Input type="date" name="startsOn" defaultValue={member.starts_on ?? ""} />
                </Field>
                <Field id="member-ends-on" label={t("endDate")} hint={t("endDateHint")}>
                  <Input type="date" name="endsOn" defaultValue={member.ends_on ?? ""} />
                </Field>
              </div>
              {!left ? (
                <label className="flex items-start gap-3 text-sm">
                  <input
                    type="checkbox"
                    name="endNow"
                    value="yes"
                    className="accent-primary mt-1 size-4"
                  />
                  <span>{t("endNow")}</span>
                </label>
              ) : null}
              <SubmitButton className="self-start">{t("saveDates")}</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      {canEditRole && left ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("reactivateTitle")}</CardTitle>
            <CardDescription>{t("reactivateLeftDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={reactivateMember}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="membershipId" value={member.id} />
              <Field
                id="reactivate-starts-on"
                label={t("newStartDate")}
                hint={t("newStartDateHint")}
              >
                <Input type="date" name="startsOn" />
              </Field>
              <SubmitButton className="self-start">{t("reactivate")}</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      {canEditRole && !left ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("accessTitle")}</CardTitle>
            <CardDescription>
              {member.status === "active" ? t("suspendDescription") : t("reactivateDescription")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={setMemberStatus}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="membershipId" value={member.id} />
              <input
                type="hidden"
                name="status"
                value={member.status === "active" ? "suspended" : "active"}
              />
              <SubmitButton
                variant={member.status === "active" ? "destructive" : "primary"}
                className="self-start"
              >
                {member.status === "active" ? t("suspend") : t("reactivate")}
              </SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("requestHistory.title")}</CardTitle>
          <CardDescription>{t("requestHistory.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="secondary" className="self-start">
            <a href={`/app/${slug}/settings/people/${member.id}/requests-export`} download>
              <Download aria-hidden />
              {t("requestHistory.download")}
            </a>
          </Button>
        </CardContent>
      </Card>

      {canEditRole ? (
        <Card className="border-danger/30">
          <CardHeader>
            <CardTitle>{t("deleteTitle")}</CardTitle>
            <CardDescription>{t("deleteDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={deleteMember}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="membershipId" value={member.id} />
              <Field id="delete-reason" label={t("deleteReason")} hint={t("deleteReasonHint")}>
                <Textarea name="reason" maxLength={500} rows={2} />
              </Field>
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  name="confirm"
                  value="yes"
                  required
                  className="accent-primary mt-1 size-4"
                />
                <span>{t("deleteConfirm", { name })}</span>
              </label>
              <SubmitButton variant="destructive" className="self-start">
                {t("deletePerson")}
              </SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
