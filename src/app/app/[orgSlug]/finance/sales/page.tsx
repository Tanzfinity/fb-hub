import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { EmptyState } from "@/components/ui/feedback";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { ActionRow, BoxBody, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace } from "@/core/tenancy";
import { londonToday } from "@/core/time";
import { FromAccounts } from "@/modules/finance/components/from-accounts";
import { FootNote, MonthBar } from "@/modules/finance/components/month-bar";
import { RemoveSalesForm, SalesForm } from "@/modules/finance/components/sales-form";
import { loadSales, loadSetup } from "@/modules/finance/data";
import { addMonths, formatMonth, monthOf, parseMonth } from "@/modules/finance/months";
import { SetupSwitch } from "@/modules/finance/components/setup-switch";
import { financeGate } from "@/modules/finance/open";
import { locationsFor, SALES_FIGURES, sourceAt } from "@/modules/finance/setup";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.sales");
  return { title: t("title") };
}

/** Sales of a month, typed: for businesses whose till or system does not send them. */
export default async function FinanceSalesPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/sales">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("finance");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/finance/sales`;
  const now = monthOf(londonToday());
  const gate = await financeGate(ws, "finance.view", { title: t("sales.title"), next: base });
  if (gate) return gate;

  const [setup, { current }] = await Promise.all([loadSetup(ws), getCurrentProperty(ws)]);
  const properties = locationsFor(setup, sp.property);
  const property =
    properties.find((l) => l.id === sp.property) ??
    properties.find((l) => l.id === current?.id) ??
    properties[0];
  // A closed property can be finished up to its last month.
  const closed = setup.closed_locations.find((l) => l.id === property?.id)?.last_month;
  const last = closed && closed < now ? closed : now;
  const month = parseMonth(sp.month, last);
  const header = (
    <>
      <PageHeader
        title={t("sales.title")}
        description={t("sales.description")}
        actions={<SetupSwitch ws={ws} at="sales" />}
      />
      <FinanceTabs ws={ws} />
    </>
  );
  if (!property)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <EmptyState title={t("noProperty")} />
      </div>
    );

  const first = addMonths(last, -11);
  const typed = await loadSales(ws, property.id, month < first ? month : first, last);
  const typedOf = (figure: string, m: string) =>
    typed.find((x) => x.figure === figure && x.month === m)?.net_pence ?? null;
  const mayType = can(ws, "finance.bills");
  const figures = SALES_FIGURES.map((figure) => {
    const source = sourceAt(property, figure, month);
    const usual = property.sources[figure];
    return {
      figure,
      pence: typedOf(figure, month),
      /** Not chosen: what Finance looks at here. A typed amount beside it has to be chosen between. */
      usual: !source && usual && usual.owner !== "typed" ? usual.owner : null,
      /** null: it is typed here, or nobody has chosen yet. */
      elsewhere: source && source.owner !== "typed" ? source.owner : null,
    };
  });
  const here = figures.filter((f) => !f.elsewhere);
  const elsewhere = figures.filter((f) => f.elsewhere);
  const href = (m: string) => `${base}?property=${property.id}&month=${m.slice(0, 7)}`;
  const past = Array.from({ length: 12 }, (_, i) => addMonths(last, -i));

  return (
    <div className="flex flex-col gap-6">
      {header}
      <MonthBar
        month={month}
        last={last}
        href={href}
        properties={properties.map((l) => ({ value: l.id, label: l.name }))}
        property={property.id}
        hidden={{ month: month.slice(0, 7) }}
      />
      <FromAccounts ws={ws} month={month} places={[{ value: property.id, label: property.name }]} />
      <TintBox
        heading="h2"
        tone="peach"
        title={t("sales.formTitle", { month: formatMonth(month) })}
        count={property.name}
      >
        {here.length === 0 ? (
          <BoxBody>
            <p>{t("sales.allElsewhere")}</p>
          </BoxBody>
        ) : mayType ? (
          <BoxBody>
            {/* A new form for each month and property: typed words never move to another one. */}
            <SalesForm
              key={`${property.id}-${month}`}
              orgSlug={slug}
              locationId={property.id}
              month={month}
              boxes={here}
            />
          </BoxBody>
        ) : (
          <OpenRows className="rounded-none">
            {here.map((f) => (
              <ActionRow
                phoneFit
                key={f.figure}
                title={t(`figures.${f.figure}`)}
                word={f.pence === null ? t("sales.notEntered") : formatPence(f.pence)}
              />
            ))}
          </OpenRows>
        )}
        {elsewhere.length ? (
          <OpenRows>
            {elsewhere.map((f) => (
              <ActionRow
                phoneFit
                key={f.figure}
                title={t(`figures.${f.figure}`)}
                meta={[
                  f.elsewhere === "none"
                    ? t("sales.notUsed")
                    : t("sales.elsewhere", { source: t(`owners.${f.elsewhere!}`) }),
                  f.pence === null ? "" : t("sales.stillTyped", { amount: formatPence(f.pence) }),
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                {mayType && f.pence !== null ? (
                  <RemoveSalesForm
                    orgSlug={slug}
                    locationId={property.id}
                    month={month}
                    figure={f.figure}
                    pence={f.pence}
                  />
                ) : null}
              </ActionRow>
            ))}
          </OpenRows>
        ) : null}
      </TintBox>
      {mayType ? null : <p className="text-muted-foreground text-sm">{t("sales.readOnly")}</p>}

      <ListRows title={t("sales.past")} description={t("sales.pastHint")} tone="cream">
        {past.map((m) => {
          const amounts = typed.filter((x) => x.month === m);
          return (
            <ListRow
              key={m}
              href={href(m)}
              title={formatMonth(m)}
              fullTitle
              meta={
                amounts.length
                  ? SALES_FIGURES.flatMap((f) => {
                      const pence = typedOf(f, m);
                      return pence === null ? [] : [`${t(`figures.${f}`)} ${formatPence(pence)}`];
                    }).join(", ")
                  : t("sales.pastNone")
              }
            />
          );
        })}
      </ListRows>
      <FootNote />
    </div>
  );
}
