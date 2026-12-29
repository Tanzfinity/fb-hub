import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { WorkforceTabs } from "@/components/app-shell/section-tabs";
import { LinkTabs } from "@/components/ui/link-tabs";
import type { Workspace } from "@/core/tenancy";

/** The top of the three HR documents pages: what is on file, letters, and the union statement. */
export async function HrDocumentsHeader({
  ws,
  page,
  title,
  description,
  actions,
}: {
  ws: Workspace;
  page: "file" | "letters" | "union";
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  const t = await getTranslations("hr.documents.tabs");
  const base = `/app/${ws.organisation.slug}/staff/documents`;
  return (
    <>
      <PageHeader title={title} description={description} actions={actions} />
      <WorkforceTabs ws={ws} />
      <LinkTabs
        label={t("label")}
        className="-mt-3"
        tabs={[
          { href: base, label: t("file"), active: page === "file" },
          { href: `${base}/letters`, label: t("letters"), active: page === "letters" },
          { href: `${base}/union`, label: t("union"), active: page === "union" },
        ]}
      />
    </>
  );
}
