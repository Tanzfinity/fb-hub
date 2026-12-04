import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowLeft, Lock } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Alert, Badge } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { isPermissionKey } from "@/core/permissions";
import { uuidSchema } from "@/core/schemas";
import { can, getAssignableRoles, getWorkspace } from "@/core/tenancy";
import { archiveRole, updateRole } from "../../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.nav");
  return { title: t("roles") };
}

const GROUP_ORDER = ["org", "billing", "locations", "people", "roles", "modules", "audit"];

export default async function RolePage({
  params,
}: PageProps<"/app/[orgSlug]/settings/roles/[roleId]">) {
  const { orgSlug, roleId } = await params;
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
  const editable = canManage && !role.is_system && !role.archived_at && role.assignable;
  const granted = new Set(role.permissionKeys);

  const groups = new Map<string, { key: string; description: string }[]>();
  for (const p of permissions ?? []) {
    const group = p.key.split(".")[0];
    groups.set(group, [...(groups.get(group) ?? []), p]);
  }
  const orderedGroups = [...groups.entries()].sort(
    (a, b) => GROUP_ORDER.indexOf(a[0]) - GROUP_ORDER.indexOf(b[0]),
  );

  return (
    <div className="flex flex-col gap-6">
      <Link
        href={`/app/${slug}/settings/roles`}
        className="text-primary flex items-center gap-1 text-sm font-semibold hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t("backToRoles")}
      </Link>

      {role.is_system ? (
        <Alert tone="info" title={t("systemTitle")}>
          {t("systemBody")}
        </Alert>
      ) : !role.assignable && canManage ? (
        <Alert tone="info">{t("cannotEditHigher")}</Alert>
      ) : null}

      <ActionForm action={updateRole} className="gap-6">
        <input type="hidden" name="orgSlug" value={slug} />
        <input type="hidden" name="roleId" value={role.id} />
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-2xl font-extrabold">{role.name}</CardTitle>
              {role.is_system ? (
                <Badge>
                  <Lock aria-hidden />
                  {t("system")}
                </Badge>
              ) : (
                <Badge tone="accent">{t("custom")}</Badge>
              )}
              {role.archived_at ? <Badge tone="warning">{t("archivedBadge")}</Badge> : null}
            </div>
            {role.description ? <CardDescription>{role.description}</CardDescription> : null}
          </CardHeader>
          {editable ? (
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Field id="role-name" label={t("name")}>
                <Input name="name" required maxLength={60} defaultValue={role.name} />
              </Field>
              <Field id="role-description" label={t("descriptionLabel")}>
                <Input name="description" maxLength={300} defaultValue={role.description ?? ""} />
              </Field>
            </CardContent>
          ) : null}
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("permissionsTitle")}</CardTitle>
            <CardDescription>{t("permissionsDescription")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            {orderedGroups.map(([group, perms]) => (
              <fieldset key={group} className="flex flex-col gap-2">
                <legend className="eyebrow mb-2">{tg(group as never)}</legend>
                <div className="grid gap-2 md:grid-cols-2">
                  {perms.map((p) => {
                    const youHold = isPermissionKey(p.key) && workspace.permissions.has(p.key);
                    return (
                      <CheckboxTile
                        key={p.key}
                        name="permissions"
                        value={p.key}
                        label={p.description}
                        hint={!youHold && editable ? t("youLack") : undefined}
                        defaultChecked={granted.has(p.key)}
                        disabled={!editable || !youHold}
                      />
                    );
                  })}
                </div>
              </fieldset>
            ))}
            {/* Permissions you cannot change are re-sent so they are kept as they are. */}
            {editable
              ? role.permissionKeys
                  .filter((k) => !(isPermissionKey(k) && workspace.permissions.has(k)))
                  .map((k) => <input key={k} type="hidden" name="permissions" value={k} />)
              : null}
            {editable ? <SubmitButton className="self-start">{t("save")}</SubmitButton> : null}
          </CardContent>
        </Card>
      </ActionForm>

      {canManage && !role.is_system && role.assignable ? (
        <Card>
          <CardHeader>
            <CardTitle>{role.archived_at ? t("restoreTitle") : t("archiveTitle")}</CardTitle>
            <CardDescription>
              {role.archived_at ? t("restoreDescription") : t("archiveDescription")}
            </CardDescription>
          </CardHeader>
          <CardContent>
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
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
