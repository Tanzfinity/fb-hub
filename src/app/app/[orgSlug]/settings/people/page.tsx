import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { ListRow, ListRows, type RowStatus } from "@/components/ui/list-row";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { PeopleSearchForm } from "@/components/people/people-search-form";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { fetchAll, fetchInChunks } from "@/lib/supabase/fetch-all";
import { invitablePlaces, reachesPerson, sharesPlace } from "@/core/department-access";
import { byName, matchesSearch, searchWords } from "@/core/people-search";
import { staffEmails } from "@/core/staff-emails";
import { can, getAssignableRoles, getWorkspace } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { legalPaths } from "@/legal/links";
import { SettingsTop } from "../_parts/settings-top";
import { revokeInvitation } from "../actions";
import { InviteForm } from "./invite-form";
import { OtherPropertyForm } from "./other-property-form";

/** Names shown at once under "Add from another property"; the search returns one more when there are more. */
const OTHERS_SHOWN = 50;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.nav");
  return { title: t("people") };
}

export default async function PeoplePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/settings/people">) {
  const { orgSlug } = await params;
  const { new: newParam, q: rawQ, find: rawFind, place } = await searchParams;
  const q = searchWords(rawQ);
  const find = searchWords(rawFind);
  const workspace = await getWorkspace(orgSlug);
  if (!can(workspace, "people.view")) notFound();
  const canManage = can(workspace, "people.manage");
  const inviting = canManage && newParam === "person";
  const addingOther = canManage && newParam === "other-property";
  const t = await getTranslations("settings.people");
  const ts = await getTranslations("peopleSearch");
  const tc = await getTranslations("common");
  const format = await getFormatter();
  const orgId = workspace.organisation.id;
  const base = `/app/${workspace.organisation.slug}/settings/people`;

  const supabase = await createClient();
  const [
    { data: memberships },
    roles,
    { data: locations },
    { data: assignments },
    invitationsRes,
    { data: departments },
  ] = await Promise.all([
    loaded(
      fetchAll((from, to) =>
        supabase
          .from("memberships")
          .select("id, user_id, role_id, status, joined_at, ends_on")
          .eq("organisation_id", orgId)
          .is("deleted_at", null)
          .order("joined_at")
          .order("id")
          .range(from, to),
      ),
    ),
    getAssignableRoles(workspace),
    loaded(
      supabase
        .from("locations")
        .select("id, name")
        .eq("organisation_id", orgId)
        .is("archived_at", null)
        .order("name"),
    ),
    loaded(
      fetchAll((from, to) =>
        supabase
          .from("employee_assignments")
          .select(
            "membership_id, location_id, department_id, is_main_department, added_from_elsewhere",
          )
          .eq("organisation_id", orgId)
          .order("membership_id")
          .order("id")
          .range(from, to),
      ),
    ),
    loaded(
      canManage
        ? supabase
            .from("invitations")
            .select("id, email, role_id, location_id, created_at, expires_at")
            .eq("organisation_id", orgId)
            .is("accepted_at", null)
            .is("revoked_at", null)
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [] as never[] }),
    ),
    loaded(
      supabase
        .from("departments")
        .select("id, name, location_id, archived_at")
        .eq("organisation_id", orgId)
        .order("name"),
    ),
  ]);

  // People who have left stay listed (kept until reactivated or deleted), after everyone else.
  const hasLeft = (m: { status: string; ends_on: string | null }) =>
    m.status === "suspended" && m.ends_on !== null;
  // Someone who runs only departments sees the people who work in them, not the whole business.
  const wide =
    can(workspace, "locations.access_all") ||
    can(workspace, "departments.access_all") ||
    workspace.wholePropertyLocationIds.size > 0;
  const placesOf = (id: string) => (assignments ?? []).filter((a) => a.membership_id === id);
  const visible = (memberships ?? []).filter(
    (m) => wide || m.id === workspace.membershipId || sharesPlace(workspace, [], placesOf(m.id)),
  );
  const people = visible;
  const leftCount = people.filter(hasLeft).length;
  const userIds = people.map((m) => m.user_id);
  const [{ data: profiles }, emails] = await Promise.all([
    loaded(
      fetchInChunks(userIds, 200, (chunk) =>
        supabase.from("profiles").select("id, full_name, preferred_name").in("id", chunk),
      ),
    ),
    // Only their own for ordinary staff (see staffEmails).
    staffEmails(
      workspace,
      people.map((m) => m.id),
    ),
  ]);

  const roleName = new Map(roles.map((r) => [r.id, r.name]));
  const locationName = new Map((locations ?? []).map((l) => [l.id, l.name]));
  const departmentName = new Map((departments ?? []).map((d) => [d.id, d.name]));
  const profileById = new Map((profiles ?? []).map((p) => [p.id, p]));
  const assignable = roles.filter((r) => r.assignable);
  const defaultRole = assignable.find((r) => r.key === "team_member") ?? assignable[0];
  const invitations = invitationsRes.data ?? [];
  const places = invitablePlaces(
    workspace,
    workspace.assignedLocationIds,
    locations ?? [],
    (departments ?? []).filter((d) => !d.archived_at),
  );
  // Managers of some properties see only their own; people of the others are found by name and job
  // (people_at_other_properties). Somebody with access to all properties uses the person's page.
  const canAddOther =
    canManage &&
    !places.anywhere &&
    places.locations.length > 0 &&
    (assignments ?? []).some((a) => !locationName.has(a.location_id));
  const others =
    addingOther && canAddOther
      ? await Promise.all(
          places.locations.map((l) =>
            supabase.rpc("people_at_other_properties", {
              p_org: orgId,
              p_location: l.id,
              p_search: find || undefined,
            }),
          ),
        )
      : [];
  const othersFailed = others.some((r) => r.error);

  // Each person as one row: who they are, what they do, where they work and whether they have left.
  const everyone = people.map((m) => {
    const p = profileById.get(m.user_id);
    // Each property once, with every department they work in there (main one first).
    const mine = (assignments ?? []).filter(
      (a) => a.membership_id === m.id && locationName.has(a.location_id),
    );
    const sites = [...new Set(mine.map((a) => a.location_id))].map((l) => {
      const depts = mine
        .filter((a) => a.location_id === l && a.department_id)
        .sort((x, y) => Number(y.is_main_department) - Number(x.is_main_department))
        .map((a) => departmentName.get(a.department_id!))
        .filter(Boolean);
      return depts.length > 0
        ? t("siteDepartments", {
            property: locationName.get(l)!,
            departments: depts.join(", "),
          })
        : locationName.get(l)!;
    });
    return {
      m,
      name: p?.preferred_name || p?.full_name || tc("unnamedColleague"),
      meta: [
        roleName.get(m.role_id) ?? "—",
        // Added from another property: a name and a role, as on the person's page.
        !mine.some((a) => a.added_from_elsewhere) ||
        reachesPerson(workspace, workspace.assignedLocationIds, placesOf(m.id))
          ? emails.get(m.id)
          : null,
        sites.join("; "),
        mine.some((a) => a.added_from_elsewhere) ? t("otherProperty.tag") : null,
      ]
        .filter(Boolean)
        .join(" · "),
    };
  });
  // By name; people who have left come after everyone else. The search reads what the row shows.
  const rows = everyone
    .filter((r) => matchesSearch(q, [r.name, profileById.get(r.m.user_id)?.full_name, r.meta]))
    .sort((a, b) => Number(hasLeft(a.m)) - Number(hasLeft(b.m)) || byName(a, b));
  const statusOf = (m: (typeof people)[number]): RowStatus | undefined =>
    hasLeft(m)
      ? { label: t("statusLeft", { date: formatDate(m.ends_on!) }), tone: "neutral" }
      : m.status === "suspended"
        ? { label: t("statusSuspended"), tone: "danger" }
        : m.ends_on
          ? { label: t("statusLeaving", { date: formatDate(m.ends_on) }), tone: "warning" }
          : undefined;

  return (
    <div className="flex flex-col gap-6">
      <SettingsTop
        ws={workspace}
        title={t("membersTitle")}
        description={
          <>
            {t("membersCount", { count: people.length - leftCount })}
            {leftCount > 0 ? ` · ${t("leftCount", { count: leftCount })}` : null}
            {workspace.enabledModules.has("staff") && can(workspace, "staff.view") ? (
              <>
                {" · "}
                {t.rich("staffLink", {
                  staff: (words) => (
                    <Link
                      href={`/app/${workspace.organisation.slug}/staff`}
                      className="text-accent-text font-semibold underline underline-offset-4"
                    >
                      {words}
                    </Link>
                  ),
                })}
              </>
            ) : null}
          </>
        }
        actions={
          canManage ? (
            <>
              <Button asChild variant="secondary">
                <Link href={`${base}/deleted`}>{t("deletedLink")}</Link>
              </Button>
              <Button asChild variant="secondary">
                <Link href={`${base}/import`}>{t("import.open")}</Link>
              </Button>
              {canAddOther && !addingOther ? (
                <Button asChild variant="secondary">
                  <Link href={`${base}?new=other-property#other-property`}>
                    {t("otherProperty.title")}
                  </Link>
                </Button>
              ) : null}
              {inviting ? null : (
                <Button asChild>
                  <Link href={`${base}?new=person#new-person`}>{t("inviteTitle")}</Link>
                </Button>
              )}
            </>
          ) : undefined
        }
      />

      {inviting ? (
        <TintBox
          heading="h2"
          id="new-person"
          title={t("inviteTitle")}
          description={t("inviteDescription")}
          tone="mauve"
          className="scroll-mt-24"
        >
          <BoxBody>
            <InviteForm
              orgSlug={workspace.organisation.slug}
              roles={assignable.map((r) => ({ id: r.id, name: r.name }))}
              locations={places.locations.map((l) => ({ id: l.id, name: l.name }))}
              anywhere={places.anywhere}
              departments={places.departments.map((d) => ({
                id: d.id,
                name: d.name,
                locationId: d.location_id,
              }))}
              defaultRoleId={defaultRole?.id}
              cancel={{ href: base, label: tc("closeRow") }}
            />
          </BoxBody>
        </TintBox>
      ) : null}

      {addingOther && canAddOther ? (
        <TintBox
          heading="h2"
          id="other-property"
          title={t("otherProperty.title")}
          description={t("otherProperty.description")}
          tone="mauve"
          className="scroll-mt-24"
        >
          <BoxBody>
            {othersFailed ? (
              <Alert tone="danger">{t("otherProperty.failed")}</Alert>
            ) : (
              <OtherPropertyForm
                orgSlug={workspace.organisation.slug}
                places={places.locations.map((l, i) => ({
                  id: l.id,
                  name: l.name,
                  whole:
                    can(workspace, "departments.access_all") ||
                    workspace.wholePropertyLocationIds.has(l.id),
                  departments: places.departments
                    .filter((d) => d.location_id === l.id)
                    .map((d) => ({ id: d.id, name: d.name, archived: false })),
                  more: (others[i]?.data ?? []).length > OTHERS_SHOWN,
                  people: (others[i]?.data ?? []).slice(0, OTHERS_SHOWN).map((p) => ({
                    id: p.membership_id,
                    name: p.full_name || tc("unnamedColleague"),
                    job: p.job,
                    properties: format.list(p.properties),
                  })),
                }))}
                find={find}
                place={typeof place === "string" ? place : ""}
                cancel={{ href: base, label: tc("closeRow") }}
              />
            )}
          </BoxBody>
        </TintBox>
      ) : null}

      <PeopleSearchForm action={base} q={q} />

      <ListRows title={t("membersTitle")} count={rows.length}>
        {rows.length === 0 ? (
          <EmptyState title={q ? ts("none", { q }) : t("empty")} />
        ) : (
          rows.map(({ m, name, meta }) => {
            const isMe = m.id === workspace.membershipId;
            return (
              <ListRow
                key={m.id}
                href={canManage && !isMe ? `${base}/${m.id}` : undefined}
                title={name}
                fullTitle
                phoneFit
                meta={meta}
                trailing={isMe ? <Badge>{t("you")}</Badge> : null}
                status={statusOf(m)}
              />
            );
          })
        )}
      </ListRows>

      {canManage ? (
        <ListRows
          title={t("pendingTitle")}
          count={invitations.length}
          description={`${t("pendingDescription")} ${t("newLinkHint")}`}
          tone="mauve"
        >
          {invitations.length === 0 ? (
            <EmptyState title={t("noPending")} />
          ) : (
            invitations.map((inv) => {
              const expired = isExpired(inv.expires_at);
              return (
                <ListRow
                  key={inv.id}
                  title={inv.email}
                  fullTitle
                  tone={expired ? "warning" : "accent"}
                  meta={[
                    roleName.get(inv.role_id) ?? "—",
                    inv.location_id ? locationName.get(inv.location_id) : null,
                    expired
                      ? t("expired")
                      : t("expires", { date: format.dateTime(new Date(inv.expires_at), "short") }),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  trailing={
                    <ActionForm action={revokeInvitation} hideSuccess>
                      <input type="hidden" name="orgSlug" value={workspace.organisation.slug} />
                      <input type="hidden" name="invitationId" value={inv.id} />
                      <SubmitButton
                        variant="secondary"
                        aria-label={`${t("withdraw")}, ${inv.email}`}
                      >
                        {t("withdraw")}
                      </SubmitButton>
                    </ActionForm>
                  }
                />
              );
            })
          )}
        </ListRows>
      ) : null}

      <div className="text-muted-foreground flex max-w-5xl flex-col gap-2 text-sm">
        {canManage ? (
          <p>
            <b className="text-foreground">{t("staffNotice.title")}.</b>{" "}
            {t("staffNotice.description")}{" "}
            <Link
              href={legalPaths.staffPrivacy}
              target="_blank"
              className="text-accent-text font-semibold underline"
            >
              {t("staffNotice.link")}
            </Link>
          </p>
        ) : null}
        <p>{t("privacyNote")}</p>
      </div>
    </div>
  );
}

function isExpired(iso: string) {
  return new Date(iso).getTime() < Date.now();
}
