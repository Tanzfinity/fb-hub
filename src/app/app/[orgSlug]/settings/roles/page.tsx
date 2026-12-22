import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ChevronRight, Lock, Plus } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { Badge } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { can, getAssignableRoles, getWorkspace } from "@/core/tenancy";
import { createRole } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.nav");
  return { title: t("roles") };
}

export default async function RolesPage({ params }: PageProps<"/app/[orgSlug]/settings/roles">) {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  if (!can(workspace, "roles.manage") && !can(workspace, "people.view")) notFound();
  const canManage = can(workspace, "roles.manage");
  const t = await getTranslations("settings.roles");
  const base = `/app/${workspace.organisation.slug}/settings/roles`;

  const supabase = await createClient();
  const [roles, { data: memberships }] = await Promise.all([
    getAssignableRoles(workspace),
    supabase
      .from("memberships")
      .select("role_id")
      .eq("organisation_id", workspace.organisation.id)
      .eq("status", "active"),
  ]);
  const memberCount = new Map<string, number>();
  for (const m of memberships ?? [])
    memberCount.set(m.role_id, (memberCount.get(m.role_id) ?? 0) + 1);

  const active = roles.filter((r) => !r.archived_at);
  const archived = roles.filter((r) => r.archived_at);

  return (
    <div className="flex flex-col gap-6">
      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("createTitle")}</CardTitle>
            <CardDescription>{t("createDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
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
              <SubmitButton className="sm:col-span-2 sm:justify-self-start">
                <Plus aria-hidden />
                {t("create")}
              </SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      {can(workspace, "people.view") ? (
        <Link
          href={`${base}/positions`}
          className="glass-button flex min-h-11 items-center gap-3 rounded-(--radius-button) px-4 py-3"
        >
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-medium">{t("positionsLink")}</span>
            <span className="text-muted-foreground text-sm">{t("positionsLinkDescription")}</span>
          </span>
          <ChevronRight className="text-muted-foreground size-4" aria-hidden />
        </Link>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("listTitle")}</CardTitle>
          <CardDescription>{t("listDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-border flex flex-col divide-y">
            {active.map((r) => (
              <li key={r.id}>
                <Link
                  href={`${base}/${r.id}`}
                  className="hover:bg-surface-muted -mx-3 flex items-center gap-3 rounded-md px-3 py-3"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex flex-wrap items-center gap-2 font-medium">
                      {r.name}
                      {r.is_system ? (
                        <Badge>
                          <Lock aria-hidden />
                          {t("system")}
                        </Badge>
                      ) : (
                        <Badge tone="accent">{t("custom")}</Badge>
                      )}
                    </span>
                    <span className="text-muted-foreground truncate text-sm">
                      {t("summary", {
                        permissions: r.permissionKeys.length,
                        members: memberCount.get(r.id) ?? 0,
                      })}
                    </span>
                  </span>
                  <ChevronRight className="text-muted-foreground size-4" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      {archived.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("archivedTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-border flex flex-col divide-y">
              {archived.map((r) => (
                <li key={r.id}>
                  <Link
                    href={`${base}/${r.id}`}
                    className="text-muted-foreground block py-3 text-sm hover:underline"
                  >
                    {r.name}
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
