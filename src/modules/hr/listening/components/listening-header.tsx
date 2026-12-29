import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { WorkforceTabs } from "@/components/app-shell/section-tabs";
import { LinkTabs } from "@/components/ui/link-tabs";
import type { Workspace } from "@/core/tenancy";

/** The top of HR's three pages: surveys, activities and questions. */
export async function ListeningHeader({
  ws,
  page,
}: {
  ws: Workspace;
  page: "surveys" | "activities" | "questions";
}) {
  const t = await getTranslations("hr.listening");
  const base = `/app/${ws.organisation.slug}/staff/surveys`;
  const tab = (key: typeof page, href: string) => ({
    href,
    label: t(`tabs.${key}`),
    active: page === key,
  });
  return (
    <>
      <PageHeader title={t(`titles.${page}`)} description={t(`descriptions.${page}`)} />
      <WorkforceTabs ws={ws} />
      <LinkTabs
        label={t("pagesLabel")}
        className="-mt-3"
        tabs={[
          tab("surveys", base),
          tab("activities", `${base}/activities`),
          tab("questions", `${base}/questions`),
        ]}
      />
    </>
  );
}

/** A part that is off: said, with the way to switch it on. */
export async function PartOff({ slug }: { slug: string }) {
  const t = await getTranslations("hr.listening");
  return (
    <p>
      {t("off")}{" "}
      <a
        href={`/app/${slug}/staff/hr-setup#listening`}
        className="text-accent-text font-semibold underline underline-offset-4"
      >
        {t("toSetup")}
      </a>
    </p>
  );
}
