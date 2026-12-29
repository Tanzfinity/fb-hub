import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import { ListRow } from "@/components/ui/list-row";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import { SendPaper } from "@/modules/hr/starter/components";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.starter");
  return { title: t("title") };
}

type Mine = {
  open: boolean;
  membership_id: string;
  details: boolean;
  papers: number;
  checked: boolean;
  contract: string | null;
};
const PAYE = "https://www.gov.uk/guidance/starter-checklist-for-paye";

/** A new starter's four first steps. Open from the day somebody joins until 90 days after their first day. */
export default async function StarterPage({ params }: PageProps<"/app/[orgSlug]/me/starter">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "hr_pay");
  const t = await getTranslations("hr.starter");
  const base = `/app/${ws.organisation.slug}`;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hr_my_starter", { p_org: ws.organisation.id });
  const mine = data as unknown as Mine | null;
  const header = (
    <PageHeader
      back={{ href: `${base}/me`, label: t("back") }}
      title={t("title")}
      description={t("description")}
    />
  );
  if (error || !mine)
    return (
      <div className="flex w-full max-w-2xl flex-col gap-5">
        {header}
        <Alert tone="danger">{t("failed")}</Alert>
      </div>
    );
  if (!mine.open) notFound();
  const word = (done: boolean) => ({
    label: t(done ? "done" : "toDo"),
    tone: done ? ("success" as const) : ("warning" as const),
  });
  const contract =
    mine.contract === "signed" ? "signed" : mine.contract === "sent" ? "sent" : "none";
  return (
    <div className="flex w-full max-w-2xl flex-col gap-5">
      {header}
      <TintBox heading="h2" tone="peach" title={t("steps")}>
        <OpenRows>
          <ListRow
            href={`${base}/staff/${mine.membership_id}?tab=pay`}
            title={t("details.title")}
            meta={t("details.hint")}
            status={word(mine.details)}
            fullTitle
            phoneFit
          />
          <OpenRow
            title={t("papers.title")}
            meta={
              mine.checked
                ? t("papers.checked")
                : mine.papers
                  ? t("papers.sent", { count: mine.papers })
                  : t("papers.hint")
            }
            word={t(mine.checked ? "done" : mine.papers ? "waiting" : "toDo")}
            open={!mine.checked && !mine.papers}
            phoneFit
          >
            <div className="flex flex-col gap-4">
              <p>{t("papers.why")}</p>
              <SendPaper orgSlug={ws.organisation.slug} />
            </div>
          </OpenRow>
          <ListRow
            href={contract === "none" ? undefined : `${base}/me/letters`}
            title={t("contract.title")}
            meta={t(`contract.${contract}`)}
            status={contract === "none" ? undefined : word(contract === "signed")}
            fullTitle
            phoneFit
          />
        </OpenRows>
      </TintBox>
      <TintBox heading="h2" tone="cream" title={t("tax.title")}>
        <BoxBody>
          <p>{t("tax.body")}</p>
          <p>
            <a
              href={PAYE}
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent-text font-semibold underline underline-offset-4"
            >
              {t("tax.link")}
              <span className="sr-only"> ({t("newTab")})</span>
            </a>
          </p>
        </BoxBody>
      </TintBox>
    </div>
  );
}
