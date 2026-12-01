import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { CourseEditor } from "@/modules/training/components/course-editor";
import { getCourseForEditing, listProcedures } from "@/modules/training/queries";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("training");
  return { title: t("editCourse") };
}

export default async function EditCoursePage({
  params,
}: PageProps<"/app/[orgSlug]/training/courses/[courseId]/edit">) {
  const { orgSlug, courseId } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "training");
  if (!can(ws, "training.manage") || !uuidSchema.safeParse(courseId).success) notFound();
  const t = await getTranslations("training");
  const [loaded, procedures] = await Promise.all([
    getCourseForEditing(ws.organisation.id, courseId),
    ws.enabledModules.has("sop_library") ? listProcedures(ws.organisation.id) : Promise.resolve([]),
  ]);
  if (!loaded) notFound();
  const base = `/app/${ws.organisation.slug}/training/courses/${courseId}`;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: base, label: loaded.course.title }}
        eyebrow={t("versionNumber", { number: loaded.nextVersion })}
        title={t("editCourse")}
      />
      <CourseEditor
        orgSlug={ws.organisation.slug}
        courseId={courseId}
        procedures={procedures}
        initial={loaded.initial}
        versionNote={t("editor.versionNote", { number: loaded.nextVersion })}
      />
    </div>
  );
}
