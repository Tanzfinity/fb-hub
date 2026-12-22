import { PageHeader } from "@/components/app-shell/page-header";
import type { HomeDepartment } from "@/core/home";
import type { Workspace } from "@/core/tenancy";

/** Placeholder: task 7 of the department home plan replaces this file. */
export function DepartmentHome({
  dept,
}: {
  ws: Workspace;
  dept: HomeDepartment;
  departments: HomeDepartment[];
  atHome: boolean;
}) {
  return <PageHeader title={dept.name} />;
}
