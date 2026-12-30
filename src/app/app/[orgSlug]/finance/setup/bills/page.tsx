import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { TintBox } from "@/components/ui/tint-box";
import { can, getWorkspace } from "@/core/tenancy";
import { londonToday } from "@/core/time";
import { loadBillSetup } from "@/modules/finance/bill-load";
import { BillSetupForm } from "@/modules/finance/components/bill-setup-form";
import { SetupSwitch } from "@/modules/finance/components/setup-switch";
import { loadSetup } from "@/modules/finance/data";
import { financeGate } from "@/modules/finance/open";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.bills.setup");
  return { title: t("title") };
}

const FORM = "bills-setup";

/** Who approves bills, up to what amount, and what the check against a delivery asks. For the whole business. */
export default async function BillsSetupPage({
  params,
}: PageProps<"/app/[orgSlug]/finance/setup/bills">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("finance.bills.setup");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/finance/setup/bills`;
  const gate = await financeGate(ws, "finance.manage", { title: t("title"), next: base });
  if (gate) return gate;
  const whole = (await loadSetup(ws)).whole_business;
  const setup = whole ? await loadBillSetup(ws) : null;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <>
            <SetupSwitch ws={ws} at="bills" />
            {setup ? (
              <Button type="submit" form={FORM} className="max-lg:hidden">
                {t("save")}
              </Button>
            ) : null}
          </>
        }
      />
      <FinanceTabs ws={ws} />
      {setup ? (
        <BillSetupForm
          // A saved answer starts the form again.
          key={JSON.stringify([setup.settings, setup.roles])}
          id={FORM}
          orgSlug={slug}
          setup={setup}
          today={londonToday()}
          senders={
            <TintBox heading="h2" tone="peach" title={t("senders")}>
              <div className="border-border flex flex-col gap-1 border-t px-5 py-3">
                <p className="font-semibold">
                  {setup.senders.length ? setup.senders.join(", ") : t("nobody")}
                </p>
                <p className="text-muted-foreground text-sm">{t("sendersHint")}</p>
                {can(ws, "roles.manage") ? (
                  <Link
                    href={`/app/${slug}/settings/roles`}
                    className="text-accent-text inline-flex min-h-11 items-center self-start font-bold underline-offset-4 hover:underline"
                  >
                    {t("roles")}
                  </Link>
                ) : null}
              </div>
            </TintBox>
          }
        />
      ) : (
        <EmptyState title={t("whole")} />
      )}
    </div>
  );
}
