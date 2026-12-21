import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowLeft, Plus } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { Badge } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { DEPARTMENT_KINDS } from "@/core/schemas";
import { can, getWorkspace } from "@/core/tenancy";
import {
  archiveJobPosition,
  createJobPosition,
  deleteJobPosition,
  updateJobPosition,
} from "../../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.positions");
  return { title: t("title") };
}

/**
 * A business's job positions (Waiter, Head Chef, ...): add, rename, change the usual department,
 * archive, restore and delete unused ones (owner, 21/12/2026). Written only through the
 * job_position_* functions, which need people.manage.
 */
export default async function JobPositionsPage({
  params,
}: PageProps<"/app/[orgSlug]/settings/roles/positions">) {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  if (!can(workspace, "people.view")) notFound();
  const canManage = can(workspace, "people.manage");
  const [t, tk] = await Promise.all([
    getTranslations("settings.positions"),
    getTranslations("departmentKinds"),
  ]);
  const slug = workspace.organisation.slug;
  const orgId = workspace.organisation.id;

  const supabase = await createClient();
  const [{ data: positions }, { data: uses }] = await Promise.all([
    supabase
      .from("job_positions")
      .select("id, name, department_kind, archived_at")
      .eq("organisation_id", orgId)
      .order("name"),
    fetchAll((a, b) =>
      supabase
        .from("employee_assignments")
        .select("id, job_position_id")
        .eq("organisation_id", orgId)
        .not("job_position_id", "is", null)
        .order("id")
        .range(a, b),
    ),
  ]);
  const useCount = new Map<string, number>();
  for (const u of uses ?? []) {
    if (u.job_position_id)
      useCount.set(u.job_position_id, (useCount.get(u.job_position_id) ?? 0) + 1);
  }
  const active = (positions ?? []).filter((p) => !p.archived_at);
  const archived = (positions ?? []).filter((p) => p.archived_at);

  const kindSelect = (id: string, value: string | null) => (
    <Field id={id} label={t("departmentKind")}>
      <Select name="departmentKind" defaultValue={value ?? ""}>
        <option value="">{t("anyDepartment")}</option>
        {DEPARTMENT_KINDS.map((k) => (
          <option key={k} value={k}>
            {tk(k)}
          </option>
        ))}
      </Select>
    </Field>
  );

  const row = (p: NonNullable<typeof positions>[number]) => {
    const count = useCount.get(p.id) ?? 0;
    return (
      <li key={p.id} className="flex flex-col gap-3 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{p.name}</span>
          {p.department_kind ? <Badge>{tk(p.department_kind as never)}</Badge> : null}
          <span className="text-muted-foreground text-sm">{t("inUse", { count })}</span>
        </div>
        {canManage ? (
          <div className="flex flex-col gap-3">
            {!p.archived_at ? (
              <ActionForm action={updateJobPosition} className="grid gap-3 sm:grid-cols-3">
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="positionId" value={p.id} />
                <Field id={`pos-name-${p.id}`} label={t("name")}>
                  <Input name="name" required maxLength={80} defaultValue={p.name} />
                </Field>
                {kindSelect(`pos-kind-${p.id}`, p.department_kind)}
                <SubmitButton size="md" variant="secondary" className="self-end">
                  {t("save")}
                </SubmitButton>
              </ActionForm>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <ActionForm action={archiveJobPosition}>
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="positionId" value={p.id} />
                <input type="hidden" name="archive" value={p.archived_at ? "false" : "true"} />
                <SubmitButton size="md" variant="secondary">
                  {p.archived_at ? t("restore") : t("archive")}
                </SubmitButton>
              </ActionForm>
              {count === 0 ? (
                <ActionForm action={deleteJobPosition}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="positionId" value={p.id} />
                  <SubmitButton size="md" variant="destructive">
                    {t("delete")}
                  </SubmitButton>
                </ActionForm>
              ) : null}
            </div>
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <Link
        href={`/app/${slug}/settings/roles`}
        className="text-primary flex min-h-11 items-center gap-1 self-start text-sm font-semibold hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t("back")}
      </Link>

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("addTitle")}</CardTitle>
            <CardDescription>{t("description")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={createJobPosition} className="grid gap-4 sm:grid-cols-2">
              <input type="hidden" name="orgSlug" value={slug} />
              <Field id="pos-new-name" label={t("name")}>
                <Input name="name" required maxLength={80} placeholder={t("namePlaceholder")} />
              </Field>
              {kindSelect("pos-new-kind", null)}
              <SubmitButton className="sm:col-span-2 sm:justify-self-start">
                <Plus aria-hidden />
                {t("add")}
              </SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("listTitle")}</CardTitle>
          {!canManage ? <CardDescription>{t("description")}</CardDescription> : null}
        </CardHeader>
        <CardContent>
          {active.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t("empty")}</p>
          ) : (
            <ul className="divide-border flex flex-col divide-y">{active.map(row)}</ul>
          )}
        </CardContent>
      </Card>

      {archived.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("archivedTitle")}</CardTitle>
            <CardDescription>{t("archivedHint")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-border flex flex-col divide-y">{archived.map(row)}</ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
