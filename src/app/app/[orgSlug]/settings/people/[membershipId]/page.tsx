import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/app-shell/page-header";
import { LinkTabs } from "@/components/ui/link-tabs";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { Alert, Badge } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { invitablePlaces, reachesPerson, sharesPlace } from "@/core/department-access";
import { uuidSchema } from "@/core/schemas";
import { staffEmails } from "@/core/staff-emails";
import { can, getAssignableRoles, getWorkspace } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import {
  deleteMember,
  reactivateMember,
  setMemberStatus,
  updateMemberLocations,
  updateMemberPositions,
  updateMemberRole,
} from "../../actions";
import { Tick } from "../../_parts/tick";
import { MemberDatesForm } from "../../_parts/member-dates-form";
import { DepartmentPicker } from "../department-picker";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.nav");
  return { title: t("people") };
}

export default async function MemberPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/settings/people/[membershipId]">) {
  const { orgSlug, membershipId } = await params;
  const workspace = await getWorkspace(orgSlug);
  if (!can(workspace, "people.manage") || !uuidSchema.safeParse(membershipId).success) notFound();
  if (membershipId === workspace.membershipId) notFound();
  const t = await getTranslations("settings.people");
  const tc = await getTranslations("common");
  const slug = workspace.organisation.slug;

  const supabase = await createClient();
  const { data: member } = await loaded(
    supabase
      .from("memberships")
      .select("id, user_id, role_id, status, deleted_at, starts_on, ends_on")
      .eq("id", membershipId)
      .eq("organisation_id", workspace.organisation.id)
      .maybeSingle(),
  );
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
    loaded(
      supabase
        .from("profiles")
        .select("full_name, preferred_name")
        .eq("id", member.user_id)
        .maybeSingle(),
    ),
    getAssignableRoles(workspace),
    loaded(
      supabase
        .from("locations")
        .select("id, name")
        .eq("organisation_id", workspace.organisation.id)
        .is("archived_at", null)
        .order("name"),
    ),
    loaded(
      supabase
        .from("employee_assignments")
        .select(
          "id, location_id, department_id, job_position_id, is_main_department, added_from_elsewhere",
        )
        .eq("membership_id", member.id),
    ),
    loaded(
      supabase
        .from("departments")
        .select("id, name, location_id, archived_at")
        .eq("organisation_id", workspace.organisation.id)
        .order("name"),
    ),
    loaded(
      supabase
        .from("job_positions")
        .select("id, name, archived_at")
        .eq("organisation_id", workspace.organisation.id)
        .order("name"),
    ),
    staffEmails(workspace, [member.id]),
  ]);

  const currentRole = roles.find((r) => r.id === member.role_id);
  // Only people they share a place of work with, or everybody with access to all properties
  // (the database holds the same rule).
  const reaches = reachesPerson(workspace, workspace.assignedLocationIds, assignments ?? []);
  const canEditRole = reaches && (currentRole?.assignable ?? false);
  // Works here, but belongs to another property (employee_assignments.added_from_elsewhere): the
  // manager changes the workplace here and nothing else about the person.
  const visiting =
    !reaches && sharesPlace(workspace, workspace.assignedLocationIds, assignments ?? []);
  const canEditPlaces = canEditRole || (visiting && (currentRole?.assignable ?? false));
  // Whose departments may be chosen: all of them for the whole person, otherwise the manager's own.
  const myDepartments = new Set(
    invitablePlaces(
      workspace,
      workspace.assignedLocationIds,
      locations ?? [],
      departments ?? [],
    ).departments.map((d) => d.id),
  );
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

  const base = `/app/${slug}/settings/people/${member.id}`;
  // Leaving holds only changes, so someone who may not make them is not shown an empty tab.
  const tabs = [
    "details",
    ...(visiting ? [] : ["access"]),
    "departments",
    ...(canEditRole ? ["leaving"] : []),
  ] as const;
  const { tab: tabParam } = await searchParams;
  const tab = tabs.find((x) => x === tabParam) ?? "details";
  // The reason for leaving comes only from the function that checks who may set the date.
  const { data: dates } =
    tab === "leaving"
      ? await loaded(
          supabase
            .rpc("member_dates_list", { p_org: workspace.organisation.id })
            .eq("membership_id", member.id)
            .maybeSingle(),
        )
      : { data: null };

  // Payroll stops on approved hours or paid leave without a rate, so it is said before the person is gone.
  const { data: unpriced } =
    tab === "leaving"
      ? await loaded(supabase.rpc("hours_without_rate", { p_membership: member.id }).maybeSingle())
      : { data: null };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${slug}/settings/people`, label: t("backToPeople") }}
        title={name}
        eyebrow={[
          currentRole?.name,
          // Somebody else's staff: a name and a role, no address.
          reaches ? emails.get(member.id) : null,
          reaches && member.starts_on
            ? t("startedOn", { date: formatDate(member.starts_on) })
            : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          left ? (
            <Badge tone="neutral">{t("statusLeft", { date: formatDate(member.ends_on!) })}</Badge>
          ) : member.status === "suspended" ? (
            <Badge tone="danger">{t("statusSuspended")}</Badge>
          ) : leaving ? (
            <Badge tone="warning">
              {t("statusLeaving", { date: formatDate(member.ends_on!) })}
            </Badge>
          ) : undefined
        }
      />

      {left ? (
        <Alert tone="info">{t("leftExplainer", { date: formatDate(member.ends_on!) })}</Alert>
      ) : null}
      {!canEditRole ? (
        <Alert tone="info">
          {t(
            reaches ? "cannotEditHigherRole" : visiting ? "otherProperty.explainer" : "outOfReach",
          )}
        </Alert>
      ) : null}

      <LinkTabs
        label={t("tabs.label")}
        tabs={tabs.map((x) => ({
          href: x === "details" ? base : `${base}?tab=${x}`,
          label: t(`tabs.${x as "details"}`),
          active: x === tab,
        }))}
      />

      {tab === "details" ? (
        <>
          <TintBox
            heading="h2"
            title={t("positionsTitle")}
            description={t("positionsDescription")}
            tone="peach"
          >
            <BoxBody>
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
                          disabled={!canEditPlaces}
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
                  {canEditPlaces ? (
                    <SubmitButton className="self-start">{t("savePositions")}</SubmitButton>
                  ) : null}
                </ActionForm>
              )}
            </BoxBody>
          </TintBox>
          {reaches ? (
            <TintBox
              heading="h2"
              title={t("requestHistory.title")}
              description={t("requestHistory.description")}
              tone="mauve"
            >
              <BoxBody>
                <Button asChild variant="secondary" className="self-start">
                  <a href={`/app/${slug}/settings/people/${member.id}/requests-export`} download>
                    {t("requestHistory.download")}
                  </a>
                </Button>
              </BoxBody>
            </TintBox>
          ) : null}
        </>
      ) : null}

      {tab === "access" ? (
        <>
          <TintBox
            heading="h2"
            title={t("roleTitle")}
            description={t("roleDescription")}
            tone="peach"
          >
            <BoxBody>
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
            </BoxBody>
          </TintBox>
          {canEditRole && !left ? (
            <TintBox
              heading="h2"
              title={t("accessTitle")}
              description={
                member.status === "active" ? t("suspendDescription") : t("reactivateDescription")
              }
              tone="mauve"
            >
              <BoxBody>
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
              </BoxBody>
            </TintBox>
          ) : null}
        </>
      ) : null}

      {tab === "departments" ? (
        <TintBox
          heading="h2"
          title={t("locationsTitle")}
          description={t("locationsDescription")}
          tone="peach"
        >
          <BoxBody>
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
                        className="border-border flex flex-col gap-1 border-t pt-3 first:border-t-0 first:pt-0"
                      >
                        <legend className="float-left mb-1 w-full font-semibold">{l.name}</legend>
                        <input type="hidden" name={`assign_${l.id}`} value="1" />
                        {!visiting && here.some((a) => a.added_from_elsewhere) ? (
                          <p className="text-muted-foreground text-sm">
                            {t("otherProperty.addedHere")}
                          </p>
                        ) : null}
                        <DepartmentPicker
                          idPrefix={`assign-${l.id}`}
                          wholeName={`whole_${l.id}`}
                          deptName={`dept_${l.id}`}
                          primaryName={`primary_${l.id}`}
                          departments={(departments ?? [])
                            .filter(
                              (d) =>
                                d.location_id === l.id &&
                                (!visiting || myDepartments.has(d.id) || mine.includes(d.id)) &&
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
                          disabled={!canEditPlaces}
                        />
                      </fieldset>
                    );
                  })}
                  <p className="text-muted-foreground text-sm">{t("departmentHint")}</p>
                </div>
              )}
              {canEditPlaces && (locations ?? []).length > 0 ? (
                <SubmitButton className="self-start">{t("saveLocations")}</SubmitButton>
              ) : null}
            </ActionForm>
          </BoxBody>
        </TintBox>
      ) : null}

      {tab === "leaving" ? (
        <>
          <TintBox
            heading="h2"
            title={t("datesTitle")}
            description={t("datesDescription")}
            tone="peach"
          >
            <BoxBody>
              <MemberDatesForm
                orgSlug={slug}
                person={{
                  membership_id: member.id,
                  starts_on: member.starts_on,
                  ends_on: member.ends_on,
                  reason: dates?.reason ?? null,
                }}
                left={left}
              />
            </BoxBody>
          </TintBox>
          {left ? (
            <TintBox
              heading="h2"
              title={t("reactivateTitle")}
              description={t("reactivateLeftDescription")}
              tone="mauve"
            >
              <BoxBody>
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
              </BoxBody>
            </TintBox>
          ) : null}
          <TintBox
            heading="h2"
            title={t("deleteTitle")}
            description={t("deleteDescription")}
            tone="cream"
          >
            <BoxBody>
              {unpriced ? (
                <Alert tone="warning">
                  {t("deleteNoRate", {
                    name,
                    count: unpriced.days,
                    date: formatDate(unpriced.first_day),
                  })}
                </Alert>
              ) : null}
              <ActionForm action={deleteMember}>
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="membershipId" value={member.id} />
                <Field id="delete-reason" label={t("deleteReason")} hint={t("deleteReasonHint")}>
                  <Textarea name="reason" maxLength={500} rows={2} />
                </Field>
                <Tick name="confirm" value="yes" required label={t("deleteConfirm", { name })} />
                <SubmitButton variant="destructive" className="self-start">
                  {t("deletePerson")}
                </SubmitButton>
              </ActionForm>
            </BoxBody>
          </TintBox>
        </>
      ) : null}
    </div>
  );
}
