import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ChevronRight, Clock, ExternalLink, FileSpreadsheet, FileText, Users } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { fetchAll, fetchInChunks } from "@/lib/supabase/fetch-all";
import { reachesPerson } from "@/core/department-access";
import { staffEmails } from "@/core/staff-emails";
import { can, getAssignableRoles, getWorkspace } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { legalPaths } from "@/legal/links";
import { revokeInvitation } from "../actions";
import { InviteForm } from "./invite-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.nav");
  return { title: t("people") };
}

export default async function PeoplePage({ params }: PageProps<"/app/[orgSlug]/settings/people">) {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  if (!can(workspace, "people.view")) notFound();
  const canManage = can(workspace, "people.manage");
  const t = await getTranslations("settings.people");
  const ts = await getTranslations("settings");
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
    getAssignableRoles(workspace),
    supabase
      .from("locations")
      .select("id, name")
      .eq("organisation_id", orgId)
      .is("archived_at", null)
      .order("name"),
    fetchAll((from, to) =>
      supabase
        .from("employee_assignments")
        .select("membership_id, location_id, department_id, is_main_department")
        .eq("organisation_id", orgId)
        .order("membership_id")
        .order("id")
        .range(from, to),
    ),
    canManage
      ? supabase
          .from("invitations")
          .select("id, email, role_id, location_id, created_at, expires_at")
          .eq("organisation_id", orgId)
          .is("accepted_at", null)
          .is("revoked_at", null)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as never[] }),
    supabase
      .from("departments")
      .select("id, name, location_id, archived_at")
      .eq("organisation_id", orgId)
      .order("name"),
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
    (m) => wide || m.id === workspace.membershipId || reachesPerson(workspace, [], placesOf(m.id)),
  );
  const people = visible.sort((a, b) => Number(hasLeft(a)) - Number(hasLeft(b)));
  const leftCount = people.filter(hasLeft).length;
  const userIds = people.map((m) => m.user_id);
  const [{ data: profiles }, emails] = await Promise.all([
    fetchInChunks(userIds, 200, (chunk) =>
      supabase.from("profiles").select("id, full_name, preferred_name").in("id", chunk),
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

  return (
    <div className="flex flex-col gap-6">
      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("inviteTitle")}</CardTitle>
            <CardDescription>{t("inviteDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <InviteForm
              orgSlug={workspace.organisation.slug}
              roles={assignable.map((r) => ({ id: r.id, name: r.name }))}
              locations={(locations ?? []).map((l) => ({ id: l.id, name: l.name }))}
              departments={(departments ?? [])
                .filter((d) => !d.archived_at)
                .map((d) => ({ id: d.id, name: d.name, locationId: d.location_id }))}
              defaultRoleId={defaultRole?.id}
            />
            <Link
              href={`${base}/import`}
              className="text-primary mt-4 inline-flex items-center gap-1.5 text-sm font-semibold hover:underline"
            >
              <FileSpreadsheet className="size-4" aria-hidden />
              {t("import.open")}
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("membersTitle")}</CardTitle>
          <CardDescription>
            {t("membersCount", { count: people.length - leftCount })}
            {leftCount > 0 ? ` · ${t("leftCount", { count: leftCount })}` : ""}
          </CardDescription>
          {canManage ? (
            <Link
              href={`${base}/deleted`}
              className="text-primary self-start text-sm font-semibold hover:underline"
            >
              {t("deletedLink")}
            </Link>
          ) : null}
        </CardHeader>
        <CardContent>
          {people.length === 0 ? (
            <EmptyState icon={Users} title={t("empty")} />
          ) : (
            <ul className="divide-border flex flex-col divide-y">
              {people.map((m) => {
                const p = profileById.get(m.user_id);
                const name = p?.preferred_name || p?.full_name || tc("unnamedColleague");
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
                const isMe = m.id === workspace.membershipId;
                const content = (
                  <>
                    <span className="bg-neutral-tint text-foreground flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold">
                      {initials(name)}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex flex-wrap items-center gap-2 font-medium">
                        {name}
                        {isMe ? <Badge>{t("you")}</Badge> : null}
                        {hasLeft(m) ? (
                          <Badge>{t("statusLeft", { date: formatDate(m.ends_on!) })}</Badge>
                        ) : m.status === "suspended" ? (
                          <Badge tone="danger">{t("statusSuspended")}</Badge>
                        ) : m.ends_on ? (
                          <Badge tone="warning">
                            {t("statusLeaving", { date: formatDate(m.ends_on) })}
                          </Badge>
                        ) : null}
                      </span>
                      {emails.has(m.id) ? (
                        <span className="text-muted-foreground truncate text-sm">
                          {emails.get(m.id)}
                        </span>
                      ) : null}
                      {sites.length > 0 ? (
                        <span className="text-muted-foreground text-sm break-words">
                          {sites.join("; ")}
                        </span>
                      ) : null}
                    </span>
                    <Badge tone="info" className="hidden sm:inline-flex">
                      {roleName.get(m.role_id) ?? "—"}
                    </Badge>
                  </>
                );
                return (
                  <li key={m.id}>
                    {canManage && !isMe ? (
                      <Link
                        href={`${base}/${m.id}`}
                        className="hover:bg-surface-muted -mx-3 flex items-center gap-3 rounded-md px-3 py-3"
                      >
                        {content}
                        <ChevronRight className="text-muted-foreground size-4" aria-hidden />
                      </Link>
                    ) : (
                      <div className="flex items-center gap-3 py-3">{content}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("pendingTitle")}</CardTitle>
            <CardDescription>{t("pendingDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            {invitations.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t("noPending")}</p>
            ) : (
              <ul className="divide-border flex flex-col divide-y">
                {invitations.map((inv) => {
                  const expired = isExpired(inv.expires_at);
                  return (
                    <li
                      key={inv.id}
                      className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center"
                    >
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-medium">{inv.email}</span>
                        <span className="text-muted-foreground flex items-center gap-1 text-sm">
                          <Clock className="size-3.5" aria-hidden />
                          {roleName.get(inv.role_id) ?? "—"}
                          {inv.location_id
                            ? ` · ${locationName.get(inv.location_id) ?? ""}`
                            : ""} ·{" "}
                          {expired
                            ? t("expired")
                            : t("expires", {
                                date: format.dateTime(new Date(inv.expires_at), "short"),
                              })}
                        </span>
                      </span>
                      {expired ? <Badge tone="warning">{t("expired")}</Badge> : null}
                      <ActionForm action={revokeInvitation} hideSuccess>
                        <input type="hidden" name="orgSlug" value={workspace.organisation.slug} />
                        <input type="hidden" name="invitationId" value={inv.id} />
                        <SubmitButton variant="ghost" size="sm" className="h-11 sm:h-9">
                          {t("withdraw")}
                        </SubmitButton>
                      </ActionForm>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="text-muted-foreground mt-4 text-xs">{t("newLinkHint")}</p>
          </CardContent>
        </Card>
      ) : null}

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="text-accent-text size-5" aria-hidden />
              {t("staffNotice.title")}
            </CardTitle>
            <CardDescription>{t("staffNotice.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            <Link
              href={legalPaths.staffPrivacy}
              target="_blank"
              className="text-primary inline-flex items-center gap-1.5 text-sm font-semibold hover:underline"
            >
              {t("staffNotice.link")}
              <ExternalLink className="size-4" aria-hidden />
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <p className="text-muted-foreground text-xs">{ts("people.privacyNote")}</p>
    </div>
  );
}

function initials(name: string) {
  return (
    name
      .split(/[\s@.]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "?"
  );
}

function isExpired(iso: string) {
  return new Date(iso).getTime() < Date.now();
}
