import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { getWorkspace } from "@/core/tenancy";
import { LinkCard } from "@/modules/finance/components/link-card";
import { ChooseForm, SwitchButton } from "@/modules/finance/components/link-forms";
import { SetupSwitch } from "@/modules/finance/components/setup-switch";
import { loadAccountsToSort, loadFound, loadLinks } from "@/modules/finance/link-load";
import { LINKS_PATH, problemIn } from "@/modules/finance/links";
import { financeGate } from "@/modules/finance/open";

/** "Read now" waits for Xero for up to 90 seconds (link-figure-actions.ts): this is the limit of the actions of this page. */
export const maxDuration = 120;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.links");
  return { title: t("title") };
}

/** Each company and the accounting software it uses: sign in, choose the organisation, disconnect. */
export default async function AccountsSetupPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/setup/accounts">) {
  const [{ orgSlug }, query] = await Promise.all([params, searchParams]);
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("finance.links");
  const tf = await getTranslations("finance");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}${LINKS_PATH}`;
  const gate = await financeGate(ws, "finance.manage", { title: t("title"), next: base });
  if (gate) return gate;
  const start =
    typeof query.start === "string" && /^[0-9a-f-]{36}$/.test(query.start) ? query.start : null;
  const [links, found, toSort] = await Promise.all([
    loadLinks(ws),
    start ? loadFound(ws, start) : null,
    loadAccountsToSort(ws),
  ]);
  const problem = found === "over" ? "over" : problemIn(query.problem);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        back={{ href: `/app/${slug}/finance/setup`, label: tf("setup.title") }}
        actions={<SetupSwitch ws={ws} at="accounts" />}
      />
      <FinanceTabs ws={ws} />
      {links ? (
        <>
          {problem ? (
            <Alert tone={problem === "cancelled" ? "info" : "warning"}>
              {t(`problem.${problem}`)}
            </Alert>
          ) : null}
          {links.off ? (
            <Alert tone="info" live={false}>
              {t(`off.${links.off}`)}
            </Alert>
          ) : null}
          {links.shared_demo ? (
            <Alert tone="info" live={false}>
              {t("sharedDemo")}
            </Alert>
          ) : !links.may_manage ? (
            <Alert tone="info" live={false}>
              {t("askManager")}
            </Alert>
          ) : null}
          {start && found && found !== "over" && found !== "chosen" ? (
            <TintBox
              heading="h2"
              tone="mauve"
              title={t("chooseTitle")}
              description={t("chooseHint")}
            >
              <div className="border-border border-t">
                <ChooseForm orgSlug={slug} start={start} found={found} cancelHref={base} />
              </div>
            </TintBox>
          ) : null}
          {links.companies.length ? (
            <div className="grid items-start gap-6 lg:grid-cols-2">
              {links.companies.map((c) => (
                <LinkCard
                  key={c.id}
                  orgSlug={slug}
                  company={c}
                  links={links}
                  sort={toSort.find((s) => s.company === c.id)}
                />
              ))}
            </div>
          ) : (
            <EmptyState title={t("noCompanies")} />
          )}
          {links.may_manage &&
          links.switched_on !== null &&
          (!links.off || links.off === "business") ? (
            <TintBox heading="h2" tone="cream" title={t("switchTitle")}>
              <BoxBody>
                <p className="text-muted-foreground text-sm">
                  {t(links.switched_on ? "switchOnHint" : "switchOffHint")}
                </p>
                <SwitchButton orgSlug={slug} on={links.switched_on} />
              </BoxBody>
            </TintBox>
          ) : null}
        </>
      ) : (
        <EmptyState title={t("whole")} />
      )}
    </div>
  );
}
