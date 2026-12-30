import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CopyText } from "@/core/visitor/copy-text";
import { NotPublicNote } from "@/components/app-shell/demo-note";
import { Alert } from "@/components/ui/feedback";
import { BoxBody, FactRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { siteOrigin } from "@/lib/site-origin";
import { createClient } from "@/lib/supabase/server";
import { JobPageForm } from "@/modules/hr/hiring/components/job-page-form";
import { getHiringWorkspace, HiringFrame, readHiring } from "@/modules/hr/hiring/frame";
import type { JobPage } from "@/modules/hr/hiring/shared";
import { twoStepOk } from "@/core/two-step";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.hiring");
  return { title: t("title") };
}

/** The one page that strangers can open: its switch, words, questions and address. */
export default async function JobPageSettings({
  params,
}: PageProps<"/app/[orgSlug]/staff/hiring/job-page">) {
  const { orgSlug } = await params;
  const ws = await getHiringWorkspace(orgSlug, "page");
  const t = await getTranslations("hr.hiring");
  const supabase = await createClient();
  const [data, answer] = await Promise.all([
    readHiring(ws),
    twoStepOk(ws) ? supabase.rpc("hr_job_page", { p_org: ws.organisation.id }) : null,
  ]);
  const p = (answer?.data ?? null) as unknown as JobPage | null;
  const link = p?.slug ? `${await siteOrigin()}/jobs/${p.slug}` : null;
  const shown = data.vacancies?.vacancies.filter((v) => v.state === "open" && v.on_page).length;
  return (
    <HiringFrame ws={ws} tab="page" data={{ ...data, off: data.off || p?.part_on === false }}>
      {!p && !data.failed ? <Alert tone="danger">{t("failed")}</Alert> : null}
      {p?.part_on ? (
        <>
          <NotPublicNote ws={ws} />
          <TintBox heading="h2" tone="peach" title={t("page.state")}>
            <FactRows
              phoneFit
              facts={[
                {
                  label: t("page.visitors"),
                  value: t(p.open ? "page.isOpen" : p.on ? "page.notYet" : "page.isOff"),
                },
                shown === undefined ? null : { label: t("page.shown"), value: shown },
              ]}
            />
            {link ? (
              <BoxBody>
                <CopyText
                  id="job-page-link"
                  label={t("page.link")}
                  hint={t("page.linkHint")}
                  value={link}
                />
              </BoxBody>
            ) : null}
          </TintBox>
          {p.can_edit ? (
            <TintBox heading="h2" tone="cream" title={t("page.title")}>
              <BoxBody>
                <JobPageForm
                  key={p.version}
                  orgSlug={ws.organisation.slug}
                  page={p}
                  origin={await siteOrigin()}
                />
              </BoxBody>
            </TintBox>
          ) : (
            <p className="text-muted-foreground text-sm">{t("page.readOnly")}</p>
          )}
        </>
      ) : null}
    </HiringFrame>
  );
}
