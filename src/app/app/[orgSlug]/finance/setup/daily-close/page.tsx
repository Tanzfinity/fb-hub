import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { EmptyState } from "@/components/ui/feedback";
import { OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { getWorkspace } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { PAY_TYPES } from "@/modules/finance/close";
import { loadCloseSetup } from "@/modules/finance/close-load";
import {
  HideForm,
  PutAwayForm,
  ReasonForm,
  SecondForm,
  TillForm,
  TypesForm,
  UseForm,
  WindowForm,
} from "@/modules/finance/components/close-setup-forms";
import { Fold } from "@/modules/finance/components/fold";
import { MonthBar } from "@/modules/finance/components/month-bar";
import { SetupSwitch } from "@/modules/finance/components/setup-switch";
import { pounds } from "@/modules/finance/dash-words";
import { loadSetup } from "@/modules/finance/data";
import { financeGate } from "@/modules/finance/open";
import { locationsFor } from "@/modules/finance/setup";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.close.setup");
  return { title: t("title") };
}

/** What each property chooses about closing its days. Every question has a starting answer, so none has to be opened. */
export default async function DailyCloseSetupPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/setup/daily-close">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("finance.close.setup");
  const tf = await getTranslations("finance");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/finance/setup/daily-close`;
  const gate = await financeGate(ws, "finance.manage", { title: t("title"), next: base });
  if (gate) return gate;

  const places = locationsFor(await loadSetup(ws), sp.property);
  const place = places.find((l) => l.id === sp.property) ?? places[0];
  const head = (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={<SetupSwitch ws={ws} at="close" />}
      />
      <FinanceTabs ws={ws} />
    </>
  );
  if (!place)
    return (
      <div className="flex flex-col gap-6">
        {head}
        <EmptyState title={tf("noProperty")} />
      </div>
    );

  const { settings: s, tills } = await loadCloseSetup(ws, place.id);
  const used = tills.filter((x) => !x.archived);
  const away = tills.filter((x) => x.archived);
  const at = { orgSlug: slug, location: place.id };
  const ask = { ...at, settings: s };
  const row = (key: string, word: string) => ({
    // Another property, or a saved answer, starts the form again.
    key: `${place.id}-${key}-${word}`,
    title: t(`${key}.title` as "second.title"),
    meta: t(`${key}.meta` as "second.meta"),
    word,
    phoneFit: true,
  });
  const rows = {
    use: row("use", s.from_day ? t("use.word", { day: formatDate(s.from_day) }) : t("off")),
    tills: row("tills", t("tills.word", { n: used.length })),
    second: row("second", s.second_person ? t("yes") : t("no")),
    hide: row("hide", s.hide_report ? t("yes") : t("no")),
    reason: row(
      "reason",
      s.reason_over_pence
        ? t("reason.word", { amount: pounds(s.reason_over_pence) })
        : t("reason.any"),
    ),
    types: row("types", t("types.word", { n: s.pay_types.length, total: PAY_TYPES.length })),
    window: row("window", t("window.word", { n: s.count_window_days })),
  };
  const { key: useKey, ...use } = rows.use;
  const { key: secondKey, ...second } = rows.second;
  const { key: hideKey, ...hide } = rows.hide;
  const { key: reasonKey, ...reason } = rows.reason;
  const { key: typesKey, ...types } = rows.types;
  const { key: windowKey, ...window } = rows.window;
  return (
    <div className="flex flex-col gap-6">
      {head}
      <MonthBar
        properties={places.map((l) => ({ value: l.id, label: l.name }))}
        property={place.id}
      />
      <TintBox heading="h2" tone="mauve" title={t("box", { property: place.name })}>
        <OpenRows>
          <OpenRow key={useKey} {...use} open={!s.from_day}>
            <UseForm {...ask} today={londonToday()} />
          </OpenRow>
          <OpenRow
            // Stays open while tills are added one after another.
            key={`${place.id}-tills`}
            title={rows.tills.title}
            meta={rows.tills.meta}
            word={rows.tills.word}
            phoneFit
          >
            <div className="divide-border border-border divide-y rounded-(--radius-box) border">
              {used.map((x) => (
                <Fold
                  key={x.id}
                  title={t("tills.line", { name: x.name, amount: pounds(x.float_pence) })}
                >
                  <TillForm key={`${x.name}-${x.float_pence}`} {...at} till={x} />
                  <PutAwayForm {...at} till={x} />
                </Fold>
              ))}
              <Fold key={`new-${tills.length}`} title={t("tills.another")}>
                <TillForm {...at} />
              </Fold>
              {away.length ? (
                <Fold title={t("tills.awayTitle", { n: away.length })}>
                  {away.map((x) => (
                    <section key={x.id} aria-label={x.name} className="flex flex-col gap-2">
                      <h3 className="font-bold">{x.name}</h3>
                      <PutAwayForm {...at} till={x} />
                    </section>
                  ))}
                </Fold>
              ) : null}
            </div>
          </OpenRow>
          <OpenRow key={secondKey} {...second}>
            <SecondForm {...ask} />
          </OpenRow>
          <OpenRow key={hideKey} {...hide}>
            <HideForm {...ask} />
          </OpenRow>
          <OpenRow key={reasonKey} {...reason}>
            <ReasonForm {...ask} />
          </OpenRow>
          <OpenRow key={typesKey} {...types}>
            <TypesForm {...ask} />
          </OpenRow>
          <OpenRow key={windowKey} {...window}>
            <WindowForm {...ask} />
          </OpenRow>
        </OpenRows>
      </TintBox>
      <p className="text-muted-foreground max-w-3xl text-sm">{t("people")}</p>
    </div>
  );
}
