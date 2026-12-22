import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { canOpenDepartment } from "@/core/department-access";
import { homeFor, loadHomeDepartments } from "@/core/home";
import { listMyProperties } from "@/core/properties";
import { uuidSchema } from "@/core/schemas";
import { getWorkspace } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import { DepartmentHome } from "../_lib/department-home";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("departmentPage");
  return { title: t("title") };
}

/**
 * One department's dashboard, by its address. Someone whose home is a department opens only the
 * departments they belong to; for everyone else the rule is the one RLS uses (access-all, an
 * assignment to it, or a whole-property assignment at its property). Anything else is "Page not
 * found", the same as a department that does not exist.
 */
export default async function DepartmentPage({
  params,
}: PageProps<"/app/[orgSlug]/departments/[departmentId]">) {
  const { orgSlug, departmentId } = await params;
  if (!uuidSchema.safeParse(departmentId).success) notFound();
  const ws = await getWorkspace(orgSlug);
  // Known from the workspace already, so nothing is read for a department that is not theirs.
  if (homeFor(ws) === "department" && !ws.departmentIds.has(departmentId)) notFound();
  const supabase = await createClient();
  const [{ data: dept, error }, own, properties] = await Promise.all([
    supabase
      .from("departments")
      .select("id, name, kind, location_id, archived_at")
      .eq("organisation_id", ws.organisation.id)
      .eq("id", departmentId)
      .maybeSingle(),
    loadHomeDepartments(ws),
    listMyProperties(ws),
  ]);
  // A failed read is not "Page not found": the error page offers another try.
  if (error) throw new Error(`Department could not be loaded (${error.code ?? "unknown"})`);
  if (!dept || !canOpenDepartment(ws, dept)) notFound();

  return (
    <DepartmentHome
      ws={ws}
      dept={{
        id: dept.id,
        name: dept.name,
        kind: dept.kind,
        location_id: dept.location_id,
        locationName: properties.find((p) => p.id === dept.location_id)?.name ?? null,
      }}
      // The switcher lists the person's own departments only; if they could not be read there is
      // no switcher, and the page itself still stands.
      departments={own.ok ? own.departments : []}
      atHome={false}
    />
  );
}
