import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { CourseEditor } from "@/modules/training/components/course-editor";
import { listProcedures } from "@/modules/training/queries";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("training");
  return { title: t("newCourse") };
}

export default async function NewCoursePage({
  params,
}: PageProps<"/app/[orgSlug]/training/courses/new">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "training");
  if (!can(ws, "training.manage")) notFound();
  const t = await getTranslations("training");
  const procedures = ws.enabledModules.has("sop_library")
    ? await listProcedures(ws.organisation.id)
    : [];

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${ws.organisation.slug}/training`, label: t("title") }}
        title={t("newCourse")}
        description={t("newCourseDescription")}
      />
      <CourseEditor
        orgSlug={ws.organisation.slug}
        courseId={null}
        procedures={procedures}
        initial={{
          title: "",
          description: "",
          validMonths: "",
          passMark: 80,
          linkedSopId: "",
          assignOnSopPublish: true,
          lessons: [],
          questions: [],
        }}
      />
    </div>
  );
}
