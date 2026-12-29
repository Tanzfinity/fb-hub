import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { can, getAssignableRoles, getWorkspace } from "@/core/tenancy";
import { SettingsTop } from "../_parts/settings-top";
import { createRole } from "../actions";
import { RolesTabs } from "./roles-tabs";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.nav");
  return { title: t("roles") };
}

export default async function RolesPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/settings/roles">) {
  const { new: newParam, archived: archivedParam } = await searchParams;
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  if (!can(workspace, "roles.manage") && !can(workspace, "people.view")) notFound();
  const canManage = can(workspace, "roles.manage");
  const adding = canManage && newParam === "role";
  const [t, tc] = await Promise.all([getTranslations("settings.roles"), getTranslations("common")]);
  const base = `/app/${workspace.organisation.slug}/settings/roles`;

  const supabase = await createClient();
  const [roles, { data: memberships }] = await Promise.all([
    getAssignableRoles(workspace),
    loaded(
      supabase
        .from("memberships")
        .select("role_id")
        .eq("organisation_id", workspace.organisation.id)
        .eq("status", "active"),
    ),
  ]);
  const memberCount = new Map<string, number>();
  for (const m of memberships ?? [])
    memberCount.set(m.role_id, (memberCount.get(m.role_id) ?? 0) + 1);

  const active = roles.filter((r) => !r.archived_at);
  const archived = roles.filter((r) => r.archived_at);

  const showArchived = archivedParam === "1" && archived.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <SettingsTop
        ws={workspace}
        title={t("listTitle")}
        description={t("listDescription")}
        actions={
          canManage && !adding ? (
            <Button asChild>
              <Link href={`${base}?new=role#new-role`}>{t("createTitle")}</Link>
            </Button>
          ) : undefined
        }
      />
      <RolesTabs ws={workspace} />

      {adding ? (
        <TintBox
          heading="h2"
          id="new-role"
          title={t("createTitle")}
          description={t("createDescription")}
          tone="mauve"
          className="scroll-mt-24"
        >
          <BoxBody>
            <ActionForm action={createRole} className="grid gap-4 sm:grid-cols-2">
              <input type="hidden" name="orgSlug" value={workspace.organisation.slug} />
              <Field id="role-name" label={t("name")}>
                <Input name="name" required maxLength={60} placeholder={t("namePlaceholder")} />
              </Field>
              <Field id="role-copy" label={t("copyFrom")}>
                <Select name="copyFromRoleId" defaultValue="">
                  <option value="">{t("startEmpty")}</option>
                  {active
                    .filter((r) => r.assignable)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                </Select>
              </Field>
              <div className="sm:col-span-2">
                <Field id="role-description" label={t("descriptionLabel")}>
                  <Input name="description" maxLength={300} />
                </Field>
              </div>
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <SubmitButton>{t("create")}</SubmitButton>
                <Button asChild variant="secondary">
                  <Link href={base}>{tc("cancel")}</Link>
                </Button>
              </div>
            </ActionForm>
          </BoxBody>
        </TintBox>
      ) : null}

      <ListRows
        title={showArchived ? t("archivedTitle") : t("listTitle")}
        count={showArchived ? archived.length : active.length}
      >
        {(showArchived ? archived : active).map((r) => (
          <ListRow
            key={r.id}
            href={`${base}/${r.id}`}
            title={r.name}
            fullTitle
            meta={t("summary", {
              permissions: r.permissionKeys.length,
              members: memberCount.get(r.id) ?? 0,
            })}
            status={{ label: r.is_system ? t("system") : t("custom"), tone: "neutral" }}
          />
        ))}
      </ListRows>

      {archived.length > 0 ? (
        <Link
          href={showArchived ? base : `${base}?archived=1`}
          className="text-muted-foreground inline-flex min-h-11 items-center self-start text-sm underline"
        >
          {showArchived ? t("hideArchived") : t("showArchived", { count: archived.length })}
        </Link>
      ) : null}
    </div>
  );
}
