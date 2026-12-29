import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { LoadProblem } from "@/components/load-problem";
import type { Workspace } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";

/**
 * Open issues and tasks per department at the selected property. Counts come
 * from rows the manager can see (RLS), so a department manager sees their own.
 */
export async function DepartmentsToday({ ws }: { ws: Workspace }) {
  const t = await getTranslations("overview");
  const m = ws.enabledModules;
  const base = `/app/${ws.organisation.slug}`;
  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);
  if (!current) return null;
  const org = ws.organisation.id;

  const [{ data: departments, error }, issues, tasks] = await Promise.all([
    supabase
      .from("departments")
      .select("id, name")
      .eq("organisation_id", org)
      .eq("location_id", current.id)
      .is("archived_at", null)
      .order("name"),
    m.has("incidents")
      ? supabase
          .from("incident_reports")
          .select("department_id, severity")
          .eq("organisation_id", org)
          .eq("location_id", current.id)
          .neq("status", "resolved")
          .limit(500)
      : Promise.resolve({
          data: [] as { department_id: string | null; severity: string }[],
          error: null,
        }),
    m.has("tasks")
      ? supabase
          .from("tasks")
          .select("department_id")
          .eq("organisation_id", org)
          .eq("location_id", current.id)
          .eq("status", "open")
          .limit(1000)
      : Promise.resolve({ data: [] as { department_id: string | null }[], error: null }),
  ]);

  // Never "0 open" when they could not be counted.
  if (error || issues.error || tasks.error) return <LoadProblem part="departments" />;

  const rows = [
    ...(departments ?? []).map((d) => ({ id: d.id as string | null, name: d.name })),
    { id: null, name: t("propertyWide") },
  ].map((d) => {
    const deptIssues = (issues.data ?? []).filter((i) => i.department_id === d.id);
    return {
      ...d,
      issues: deptIssues.length,
      urgent: deptIssues.filter((i) => i.severity === "high" || i.severity === "critical").length,
      tasks: (tasks.data ?? []).filter((x) => x.department_id === d.id).length,
    };
  });
  const visible = rows.filter((r) => r.id !== null || r.issues > 0 || r.tasks > 0);

  return (
    <Card className="lg:col-span-3">
      <CardHeader>
        <CardTitle>{t("departmentsTitle")}</CardTitle>
        <CardDescription>{t("departmentsHint")}</CardDescription>
      </CardHeader>
      <CardContent>
        {(departments ?? []).length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("noDepartments")}</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {visible.map((d) => (
              <li
                key={d.id ?? "property"}
                className="border-border flex flex-col gap-1 rounded-md border p-3"
              >
                <span className="font-semibold">{d.name}</span>
                <Link
                  href={`${base}/issues`}
                  className="flex min-h-11 flex-wrap items-center gap-2 text-sm hover:underline"
                >
                  {t("openIssues", { count: d.issues })}
                  {d.urgent ? (
                    <Badge tone="danger">{t("urgent", { count: d.urgent })}</Badge>
                  ) : null}
                </Link>
                {m.has("tasks") ? (
                  <span className="text-muted-foreground text-sm">
                    {t("openTasks", { count: d.tasks })}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
