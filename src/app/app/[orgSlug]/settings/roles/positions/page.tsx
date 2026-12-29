import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { EmptyState } from "@/components/ui/feedback";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody, OpenRow } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { DEPARTMENT_KINDS } from "@/core/schemas";
import { can, getWorkspace } from "@/core/tenancy";
import { SettingsTop } from "../../_parts/settings-top";
import {
  archiveJobPosition,
  createJobPosition,
  deleteJobPosition,
  updateJobPosition,
} from "../../actions";
import { RolesTabs } from "../roles-tabs";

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
  searchParams,
}: PageProps<"/app/[orgSlug]/settings/roles/positions">) {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  if (!can(workspace, "people.view")) notFound();
  const canManage = can(workspace, "people.manage");
  const { new: newParam, archived: archivedParam } = await searchParams;
  const adding = canManage && newParam === "position";
  const [t, tk, tc] = await Promise.all([
    getTranslations("settings.positions"),
    getTranslations("departmentKinds"),
    getTranslations("common"),
  ]);
  const slug = workspace.organisation.slug;
  const orgId = workspace.organisation.id;

  const supabase = await createClient();
  const [{ data: positions }, { data: uses }] = await Promise.all([
    loaded(
      supabase
        .from("job_positions")
        .select("id, name, department_kind, archived_at")
        .eq("organisation_id", orgId)
        .order("name"),
    ),
    loaded(
      fetchAll((a, b) =>
        supabase
          .from("employee_assignments")
          .select("id, job_position_id")
          .eq("organisation_id", orgId)
          .not("job_position_id", "is", null)
          .order("id")
          .range(a, b),
      ),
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
    const facts = [p.department_kind ? tk(p.department_kind as never) : null, t("inUse", { count })]
      .filter(Boolean)
      .join(" · ");
    if (!canManage) return <ListRow key={p.id} title={p.name} fullTitle meta={facts} />;
    return (
      <OpenRow key={p.id} title={p.name} meta={facts}>
        <div className="flex flex-col gap-4">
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
      </OpenRow>
    );
  };
  const base = `/app/${slug}/settings/roles/positions`;
  const showArchived = archivedParam === "1" && archived.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <SettingsTop
        ws={workspace}
        title={t("title")}
        description={t("description")}
        actions={
          canManage && !adding ? (
            <Button asChild>
              <Link href={`${base}?new=position#new-position`}>{t("addTitle")}</Link>
            </Button>
          ) : undefined
        }
      />
      <RolesTabs ws={workspace} />

      {adding ? (
        <TintBox
          heading="h2"
          id="new-position"
          title={t("addTitle")}
          tone="mauve"
          className="scroll-mt-24"
        >
          <BoxBody>
            <ActionForm action={createJobPosition} className="grid gap-4 sm:grid-cols-2">
              <input type="hidden" name="orgSlug" value={slug} />
              <Field id="pos-new-name" label={t("name")}>
                <Input name="name" required maxLength={80} placeholder={t("namePlaceholder")} />
              </Field>
              {kindSelect("pos-new-kind", null)}
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <SubmitButton>{t("add")}</SubmitButton>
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
        description={showArchived ? t("archivedHint") : undefined}
      >
        {!showArchived && active.length === 0 ? (
          <EmptyState title={t("empty")} />
        ) : (
          (showArchived ? archived : active).map(row)
        )}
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
