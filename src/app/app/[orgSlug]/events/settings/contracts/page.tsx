import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { EventsTabs } from "@/components/app-shell/section-tabs";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatDate } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { EventsLimitPage } from "@/modules/events/components/events-limit";
import { SellerForm } from "@/modules/events/documents/components/sales-settings";
import { TermsEditor } from "@/modules/events/documents/components/terms-editor";
import { loadSeller, loadTerms } from "@/modules/events/documents/data";
import { salesSettings } from "@/modules/events/documents/settings-page";

const HEADINGS = ["cancellation", "numbers", "deposit", "damage"] as const;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("events.sales");
  return { title: t("title") };
}

/** Who the documents are from, and the business's own contract terms, for the property that is open. */
export default async function EventContractsSettingsPage({
  params,
}: PageProps<"/app/[orgSlug]/events/settings/contracts">) {
  const { ws, current, back, limited, failed } = await salesSettings((await params).orgSlug);
  const [t, te] = await Promise.all([getTranslations("events.sales"), getTranslations("events")]);
  if (limited) return <EventsLimitPage title={t("title")} back={back} failed={failed} />;
  const header = (
    <PageHeader
      title={t("title")}
      description={current ? t("description", { property: current.name }) : undefined}
      back={{ href: back, label: te("settings.title") }}
    />
  );
  if (!current)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <EmptyState title={te("chooseProperty")} />
      </div>
    );
  const slug = ws.organisation.slug;
  const supabase = await createClient();
  const [seller, terms] = await Promise.all([
    loadSeller(supabase, ws.organisation.id, current.id),
    loadTerms(supabase, ws.organisation.id, current.id),
  ]);
  return (
    <div className="flex flex-col gap-6">
      {header}
      <EventsTabs ws={ws} />
      {seller.failed || terms.failed ? (
        <Alert tone="danger">{te("loadError")}</Alert>
      ) : (
        <>
          <TintBox
            heading="h2"
            tone="peach"
            title={t("seller.title")}
            description={t("seller.description")}
          >
            <BoxBody>
              <SellerForm orgSlug={slug} locationId={current.id} seller={seller.seller} />
            </BoxBody>
          </TintBox>
          <TintBox
            heading="h2"
            tone="mauve"
            title={t("terms.title")}
            count={
              terms.terms
                ? t("terms.version", {
                    version: terms.terms.version,
                    date: formatDate(terms.terms.created_at),
                  })
                : undefined
            }
            description={t("terms.description")}
          >
            <BoxBody>
              <Alert tone="warning" live={false}>
                {t("terms.solicitor")}
              </Alert>
              <TermsEditor
                key={`${current.id}-${terms.terms?.version ?? 0}`}
                orgSlug={slug}
                locationId={current.id}
                sections={
                  terms.terms?.sections ??
                  HEADINGS.map((h) => ({ heading: t(`terms.headings.${h}`), text: "" }))
                }
              />
            </BoxBody>
          </TintBox>
        </>
      )}
    </div>
  );
}
