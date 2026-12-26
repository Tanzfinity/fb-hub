import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { EventsTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { ActionRow, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { createClient } from "@/lib/supabase/server";
import { EventsLimitPage } from "@/modules/events/components/events-limit";
import { archivePrice } from "@/modules/events/documents/actions";
import { PriceForm } from "@/modules/events/documents/components/sales-settings";
import { loadPrices, type PriceItem } from "@/modules/events/documents/data";
import { rateText } from "@/modules/events/documents/draft";
import { salesSettings } from "@/modules/events/documents/settings-page";
import type { SheetSection } from "@/modules/events/constants";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("events.sales.prices");
  return { title: t("title") };
}

/** The price list proposals and contracts are written from, for the property that is open. */
export default async function EventPricesPage({
  params,
}: PageProps<"/app/[orgSlug]/events/settings/prices">) {
  const {
    ws,
    current,
    back,
    limited,
    failed: coverFailed,
  } = await salesSettings((await params).orgSlug);
  const [t, te] = await Promise.all([
    getTranslations("events.sales.prices"),
    getTranslations("events"),
  ]);
  if (limited) return <EventsLimitPage title={t("title")} back={back} failed={coverFailed} />;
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
  const { items, failed } = await loadPrices(await createClient(), ws.organisation.id, current.id);
  const active = items.filter((i) => !i.archived_at);
  const archived = items.filter((i) => i.archived_at);
  const meta = (i: PriceItem) =>
    [
      te(`sections.${i.section as SheetSection}`),
      i.vat_bp === null ? t("exempt") : t("rate", { rate: rateText(i.vat_bp) }),
      i.note,
    ]
      .filter(Boolean)
      .join(" · ");
  const price = (i: PriceItem) =>
    t(i.per_person ? "each" : "once", { price: formatPence(i.price_pence) });
  const archive = (i: PriceItem, on: boolean) => (
    <ActionForm action={archivePrice} hideSuccess>
      <input type="hidden" name="orgSlug" value={slug} />
      <input type="hidden" name="itemId" value={i.id} />
      <input type="hidden" name="archived" value={on ? "1" : "0"} />
      <SubmitButton
        size="sm"
        variant={on ? "ghost" : "secondary"}
        className="self-start"
        aria-label={t(on ? "archiveName" : "restoreName", { name: i.name })}
      >
        {t(on ? "archive" : "restore")}
      </SubmitButton>
    </ActionForm>
  );
  return (
    <div className="flex flex-col gap-6">
      {header}
      <EventsTabs ws={ws} />
      {failed ? (
        <Alert tone="danger">{te("loadError")}</Alert>
      ) : (
        <TintBox
          heading="h2"
          tone="peach"
          title={t("list")}
          count={active.length}
          description={t("listHint")}
        >
          <OpenRows>
            {active.map((i) => (
              <OpenRow phoneFit key={i.id} title={i.name} meta={meta(i)} word={price(i)}>
                <div className="flex flex-col gap-2">
                  <PriceForm orgSlug={slug} locationId={current.id} item={i} />
                  {archive(i, true)}
                </div>
              </OpenRow>
            ))}
            <OpenRow title={t("new")} open={active.length === 0}>
              <PriceForm orgSlug={slug} locationId={current.id} />
            </OpenRow>
            {archived.length ? (
              <OpenRow title={t("archived", { count: archived.length })} flush>
                {archived.map((i) => (
                  <ActionRow phoneFit key={i.id} title={i.name} meta={meta(i)} word={price(i)}>
                    {archive(i, false)}
                  </ActionRow>
                ))}
              </OpenRow>
            ) : null}
          </OpenRows>
        </TintBox>
      )}
    </div>
  );
}
