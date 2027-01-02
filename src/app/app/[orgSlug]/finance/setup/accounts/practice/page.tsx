import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { getWorkspace } from "@/core/tenancy";
import { loadLinks } from "@/modules/finance/link-load";
import { isState, LINKS_PATH } from "@/modules/finance/links";
import { financeGate } from "@/modules/finance/open";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.links.practicePage");
  return { title: t("title") };
}

/** In a demo, this stands where Xero's own sign-in page would be. It looks like Taventra Hub and says what it is. */
export default async function PracticeSignInPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/setup/accounts/practice">) {
  const [{ orgSlug }, { state }] = await Promise.all([params, searchParams]);
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("finance.links.practicePage");
  const tl = await getTranslations("finance.links");
  const gate = await financeGate(ws, "finance.manage", {
    title: t("title"),
    next: `/app/${ws.organisation.slug}${LINKS_PATH}`,
  });
  if (gate) return gate;
  const links = await loadLinks(ws);
  if (links?.provider !== "mock_xero" || !isState(state)) notFound();
  const back = "/api/finance/accounts/return";
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
      <PageHeader
        title={t("title")}
        back={{ href: `/app/${ws.organisation.slug}${LINKS_PATH}`, label: tl("title") }}
      />
      <Alert tone="info" live={false}>
        {t("notXero")}
      </Alert>
      <TintBox heading="h2" tone="mauve" title={t("ask")}>
        <BoxBody>
          <ul className="list-disc pl-5">
            <li>{t("reads.names")}</li>
            <li>{t("reads.figures")}</li>
          </ul>
          <p>{t("reads.bills")}</p>
          <div className="flex flex-wrap gap-2">
            <form method="get" action={back}>
              <input type="hidden" name="state" value={state} />
              <input type="hidden" name="code" value="practice" />
              <Button type="submit">{t("allow")}</Button>
            </form>
            <form method="get" action={back}>
              <input type="hidden" name="state" value={state} />
              <input type="hidden" name="error" value="access_denied" />
              <Button type="submit" variant="ghost">
                {t("cancel")}
              </Button>
            </form>
          </div>
        </BoxBody>
      </TintBox>
    </div>
  );
}
