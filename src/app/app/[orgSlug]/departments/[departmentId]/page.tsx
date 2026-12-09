import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Skeleton } from "@/components/ui/feedback";
import { CustomiseBoard } from "@/components/workspace/customise-board";
import { cardNames, customiseLabels } from "@/components/workspace/customise-labels";
import { canManageDepartmentPage, canOpenDepartment } from "@/core/department-access";
import { getCurrentProperty } from "@/core/properties";
import { uuidSchema } from "@/core/schemas";
import { getWorkspace } from "@/core/tenancy";
import { editableLayout } from "@/core/workspace-customise";
import { getPreference, getTemplate, layoutFor } from "@/core/workspace-prefs";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import {
  DEPARTMENT_CARD_KEYS,
  DEPARTMENT_MANDATORY,
  departmentCards,
  departmentSurface,
  ownItemsOnly,
} from "../_lib/cards";
import { DEPARTMENT_CARD_COMPONENTS, WIDE_DEPARTMENT_CARDS } from "../_lib/department-cards";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("departmentPage");
  return { title: t("title") };
}

/**
 * One department's workspace: shared cards chosen by the department's kind. Only people who
 * can access the department (the same rule as RLS: access-all, an assignment to it, or a
 * whole-property assignment at its property) can open it; anyone else gets "Page not found",
 * the same as a department that does not exist. Manage controls only for those who run it.
 */
export default async function DepartmentPage({
  params,
}: PageProps<"/app/[orgSlug]/departments/[departmentId]">) {
  const { orgSlug, departmentId } = await params;
  if (!uuidSchema.safeParse(departmentId).success) notFound();
  const ws = await getWorkspace(orgSlug);
  const supabase = await createClient();
  const { data: dept } = await supabase
    .from("departments")
    .select("id, name, kind, location_id, archived_at")
    .eq("organisation_id", ws.organisation.id)
    .eq("id", departmentId)
    .maybeSingle();
  if (!dept || !canOpenDepartment(ws, dept)) notFound();

  const manages = canManageDepartmentPage(ws, dept.id);
  const surface = departmentSurface(dept.kind);
  const allowed = departmentCards(dept.kind, ws, manages);
  const [t, tk, template, pref, labels, names, { properties }] = await Promise.all([
    getTranslations("departmentPage"),
    getTranslations("departmentKinds"),
    getTemplate(ws, surface),
    getPreference(ws, surface),
    customiseLabels(),
    cardNames("departmentCards", [...DEPARTMENT_CARD_KEYS, "tasksOwn", "issuesOwn"]),
    getCurrentProperty(ws),
  ]);
  // The editor names tasks and issues the way the cards do ("Your tasks" for own items only).
  if (ownItemsOnly("tasks", ws)) names.tasks = names.tasksOwn;
  if (ownItemsOnly("issues", ws)) names.issues = names.issuesOwn;
  const mandatory = {
    ...template,
    mandatoryKeys: [...template.mandatoryKeys, ...DEPARTMENT_MANDATORY],
  };
  const shown = layoutFor(allowed, mandatory, pref);
  const place = dept.location_id
    ? (properties.find((p) => p.id === dept.location_id)?.name ?? "")
    : t("wholeBusiness");
  const kindLabel = tk.has(dept.kind as never) ? tk(dept.kind as never) : tk("other");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${ws.organisation.slug}/departments`, label: t("allDepartments") }}
        title={dept.name}
        eyebrow={[kindLabel, place].filter(Boolean).join(" · ")}
      />
      <CustomiseBoard
        orgSlug={ws.organisation.slug}
        surface={surface}
        cards={editableLayout(allowed, template, pref, DEPARTMENT_MANDATORY)}
        names={names}
        labels={labels}
      >
        {shown.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("noCards")}</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 [&>*]:min-w-0">
            {shown.map(({ key }) => {
              const CardBody = DEPARTMENT_CARD_COMPONENTS[key];
              return (
                <div
                  key={key}
                  data-card={key}
                  className={cn("empty:hidden", WIDE_DEPARTMENT_CARDS.has(key) && "sm:col-span-2")}
                >
                  <Suspense fallback={<Skeleton className="h-28 w-full rounded-[20px]" />}>
                    <CardBody
                      ws={ws}
                      dept={{
                        id: dept.id,
                        name: dept.name,
                        kind: dept.kind,
                        location_id: dept.location_id,
                      }}
                      manages={manages}
                    />
                  </Suspense>
                </div>
              );
            })}
          </div>
        )}
      </CustomiseBoard>
    </div>
  );
}
