import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { Alert } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { isPermissionKey } from "@/core/permissions";
import { uuidSchema } from "@/core/schemas";
import { OWNER_ONLY_TO_GIVE } from "@/core/permissions";
import { can, getAssignableRoles, getWorkspace } from "@/core/tenancy";
import { Tick } from "../../_parts/tick";
import { archiveRole, deleteRole, reassignRoleMembers, updateRole } from "../../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.nav");
  return { title: t("roles") };
}

const GROUP_ORDER = ["org", "billing", "locations", "people", "roles", "modules", "audit"];

export default async function RolePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/settings/roles/[roleId]">) {
  const { orgSlug, roleId } = await params;
  const { created } = await searchParams;
  const workspace = await getWorkspace(orgSlug);
  if (!can(workspace, "roles.manage") && !can(workspace, "people.view")) notFound();
  if (!uuidSchema.safeParse(roleId).success) notFound();
  const t = await getTranslations("settings.roles");
  const tg = await getTranslations("permissionGroups");
  const slug = workspace.organisation.slug;

  const supabase = await createClient();
  const [roles, { data: permissions }] = await Promise.all([
    getAssignableRoles(workspace),
    supabase.from("permissions").select("key, description").order("key"),
  ]);
  const role = roles.find((r) => r.id === roleId);
  if (!role) notFound();

  const canManage = can(workspace, "roles.manage");
  // Every role, standard ones included, can be changed by someone who holds all its permissions
  // (owner, 21/12/2026). The database (role_save) enforces the same rules; these only shape the
  // screen. The owner role always keeps every permission (display check only).
  const isOwnerRole = role.is_system && role.key === "owner";
  const isOwnRole = role.id === workspace.role.id;
  const editable = canManage && !role.archived_at && role.holdsAll;
  const permissionsEditable = editable && !isOwnerRole && !isOwnRole;
  const canMove =
    canManage && can(workspace, "people.manage") && role.holdsAll && !isOwnerRole && !isOwnRole;
  const moveTargets = roles.filter((r) => r.id !== role.id && r.assignable);
  const granted = new Set(role.permissionKeys);

  const groups = new Map<string, { key: string; description: string }[]>();
  for (const p of permissions ?? []) {
    const group = p.key.split(".")[0];
    groups.set(group, [...(groups.get(group) ?? []), p]);
  }
  const orderedGroups = [...groups.entries()].sort(
    (a, b) => GROUP_ORDER.indexOf(a[0]) - GROUP_ORDER.indexOf(b[0]),
  );

  const canArchive = canManage && !isOwnerRole && role.holdsAll;
  // Standard roles are archive-only: they can't be recreated (role_delete refuses them).
  const canDelete = canManage && !role.is_system && role.holdsAll;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${slug}/settings/roles`, label: t("backToRoles") }}
        title={role.name}
        eyebrow={[
          role.is_system ? t("system") : t("custom"),
          role.archived_at ? t("archivedBadge") : null,
          role.description,
        ]
          .filter(Boolean)
          .join(" · ")}
      />

      {created ? <Alert tone="success">{t("created")}</Alert> : null}
      {isOwnerRole ? (
        <Alert tone="info" title={t("ownerTitle")}>
          {t("ownerBody")}
        </Alert>
      ) : role.is_system ? (
        <Alert tone="info" title={t("systemTitle")}>
          {t("systemBody")}
        </Alert>
      ) : null}
      {!role.holdsAll && canManage ? (
        <Alert tone="info">{t("cannotEditHigher")}</Alert>
      ) : isOwnRole && editable && !isOwnerRole ? (
        <Alert tone="info">{t("ownRole")}</Alert>
      ) : null}

      {/* One form: the names of the groups open their permissions, and all of them are sent. */}
      <ActionForm action={updateRole} className="gap-6">
        <input type="hidden" name="orgSlug" value={slug} />
        <input type="hidden" name="roleId" value={role.id} />
        {permissionsEditable ? <input type="hidden" name="permissionsShown" value="yes" /> : null}
        {/* Permissions you cannot change are re-sent so they are kept as they are. */}
        {permissionsEditable
          ? role.permissionKeys
              .filter(
                (k) =>
                  !(isPermissionKey(k) && workspace.permissions.has(k)) ||
                  (OWNER_ONLY_TO_GIVE.has(k) && !role.mayGiveOwnerOnly),
              )
              .map((k) => <input key={k} type="hidden" name="permissions" value={k} />)
          : null}
        <TintBox
          heading="h2"
          title={t("permissionsTitle")}
          count={role.permissionKeys.length}
          description={t("permissionsDescription")}
          tone="peach"
        >
          {editable ? (
            <BoxBody>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="role-name" label={t("name")}>
                  <Input name="name" required maxLength={60} defaultValue={role.name} />
                </Field>
                <Field id="role-description" label={t("descriptionLabel")}>
                  <Input name="description" maxLength={300} defaultValue={role.description ?? ""} />
                </Field>
              </div>
            </BoxBody>
          ) : null}
          <OpenRows>
            {orderedGroups.map(([group, perms]) => (
              <OpenRow
                key={group}
                title={tg(group as never)}
                word={
                  // As saved: hidden while the group is open, where the ticks can differ.
                  <span className="group-open/open:hidden">
                    {t("groupCount", {
                      on: perms.filter((p) => granted.has(p.key)).length,
                      all: perms.length,
                    })}
                  </span>
                }
              >
                <fieldset className="grid gap-x-8 md:grid-cols-2">
                  <legend className="sr-only">{tg(group as never)}</legend>
                  {perms.map((p) => {
                    const youHold = isPermissionKey(p.key) && workspace.permissions.has(p.key);
                    const ownerOnly = OWNER_ONLY_TO_GIVE.has(p.key);
                    const mayGive = youHold && (!ownerOnly || role.mayGiveOwnerOnly);
                    return (
                      <Tick
                        key={p.key}
                        name="permissions"
                        value={p.key}
                        label={p.description}
                        hint={
                          [
                            ownerOnly ? t("wageTotalsWarning") : "",
                            mayGive || !permissionsEditable
                              ? ""
                              : t(ownerOnly ? "ownerOnly" : "youLack"),
                          ]
                            .filter(Boolean)
                            .join(" ") || undefined
                        }
                        defaultChecked={granted.has(p.key)}
                        disabled={!permissionsEditable || !mayGive}
                      />
                    );
                  })}
                </fieldset>
              </OpenRow>
            ))}
          </OpenRows>
          {editable ? (
            <BoxBody>
              <SubmitButton className="self-start">{t("save")}</SubmitButton>
            </BoxBody>
          ) : null}
        </TintBox>
      </ActionForm>

      {(canMove && moveTargets.length > 0) || canArchive || canDelete ? (
        <TintBox heading="h2" title={t("changeTitle")} tone="mauve">
          <OpenRows>
            {canMove && moveTargets.length > 0 ? (
              <OpenRow title={t("moveTitle")} meta={t("moveDescription")}>
                <ActionForm action={reassignRoleMembers} className="max-w-xl">
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="roleId" value={role.id} />
                  <Field id="role-move-to" label={t("moveTo")}>
                    <Select name="toRoleId" required defaultValue="">
                      <option value="" disabled>
                        {t("moveTo")}
                      </option>
                      {moveTargets.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <SubmitButton variant="secondary" className="self-start">
                    {t("move")}
                  </SubmitButton>
                </ActionForm>
              </OpenRow>
            ) : null}
            {canArchive ? (
              <OpenRow
                title={role.archived_at ? t("restoreTitle") : t("archiveTitle")}
                meta={role.archived_at ? t("restoreDescription") : t("archiveDescription")}
              >
                <ActionForm action={archiveRole}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="roleId" value={role.id} />
                  <input type="hidden" name="archive" value={role.archived_at ? "false" : "true"} />
                  <SubmitButton
                    variant={role.archived_at ? "secondary" : "destructive"}
                    className="self-start"
                  >
                    {role.archived_at ? t("restore") : t("archive")}
                  </SubmitButton>
                </ActionForm>
              </OpenRow>
            ) : null}
            {canDelete ? (
              <OpenRow title={t("deleteTitle")} meta={t("deleteDescription")}>
                <ActionForm action={deleteRole}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="roleId" value={role.id} />
                  <SubmitButton variant="destructive" className="self-start">
                    {t("delete")}
                  </SubmitButton>
                </ActionForm>
              </OpenRow>
            ) : null}
          </OpenRows>
        </TintBox>
      ) : null}
    </div>
  );
}
