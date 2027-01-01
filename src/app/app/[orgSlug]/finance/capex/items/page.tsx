import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { DateSteps } from "@/components/ui/date-steps";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ActionRow, BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { ShowMoreRows } from "@/components/ui/show-more";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { can, getWorkspace, type Workspace } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { accountsCheck, ownedTotals } from "@/modules/finance/assets";
import { yearName } from "@/modules/finance/budget";
import { buyingPlaces, capexView } from "@/modules/finance/capex-page";
import { lifeWords } from "@/modules/finance/capex-words";
import {
  AssetForm,
  CapexCheckForm,
  GoneForm,
  KeepForm,
} from "@/modules/finance/components/asset-list";
import { Answer } from "@/modules/finance/components/dash/headline";
import { DownloadMenu } from "@/modules/finance/components/download-menu";
import { MonthBar } from "@/modules/finance/components/month-bar";
import { pounds } from "@/modules/finance/dash-words";
import { loadSetup } from "@/modules/finance/data";
import { addMonths, formatMonth, monthOf } from "@/modules/finance/months";
import { capexGate } from "@/modules/finance/open";
import type { Say } from "@/modules/finance/pl-words";
import {
  loadCapexCheck,
  loadOwned,
  loadPurchase,
  loadPurchases,
} from "@/modules/finance/purchase-load";
import { WHOLE_BUSINESS } from "@/modules/finance/schemas";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.capex.items");
  return { title: t("title") };
}

/** What the business owns: what each thing cost, what it is worth today, and what has gone. Depreciation comes from here. */
export default async function OwnedItemsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/capex/items">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("finance.capex");
  const say = (await getTranslations("finance")) as unknown as Say;
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/finance/capex`;
  const here = `${base}/items`;
  const gate = await capexGate(ws, { title: t("items.title"), next: here });
  if (gate) return gate;

  const { places, place, year, nameOf, mayAsk } = await capexView(ws, sp);
  const today = londonToday();
  const month = formatMonth(monthOf(today));
  const placeName = (id: string | null) =>
    id === null ? say("wholeBusiness") : (nameOf(id) ?? say("propertyLabel"));
  const head = {
    title: t("items.title"),
    description: t("items.description", {
      place: place ? placeName(place) : t("everyProperty"),
      month,
    }),
    back: { href: base, label: t("items.back") },
  };
  if (!year.assets_from)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader {...head} description={undefined} />
        <FinanceTabs ws={ws} />
        <EmptyState title={t("items.off")} body={t("items.offBody")} />
        {can(ws, "finance.view") && can(ws, "finance.manage") && year.whole ? (
          <Link
            href={`/app/${slug}/finance/setup?step=owned`}
            className="text-accent-text inline-flex min-h-11 items-center self-start font-semibold hover:underline"
          >
            {t("owned.setup")}
          </Link>
        ) : null}
      </div>
    );

  const add = typeof sp.add === "string" ? sp.add : null;
  const [items, bought, everything, one] = await Promise.all([
    loadOwned(ws, place),
    mayAsk ? loadPurchases(ws, null, year.year) : [],
    mayAsk && place ? loadOwned(ws, null) : null,
    // Of an earlier year perhaps, so not in the list.
    mayAsk && add ? loadPurchase(ws, add) : null,
  ]);
  const listed = new Set((everything ?? items).map((i) => i.purchase_id));
  const purchases = [
    ...bought,
    ...(one && !bought.some((b) => b.id === one.id)
      ? [{ ...one, expected_pence: one.cost.expected }]
      : []),
  ]
    .filter(
      (p) => (p.stage === "in_use" || p.stage === "closed") && p.in_use_from && !listed.has(p.id),
    )
    .map((p) => ({
      id: p.id,
      name: p.name,
      place: p.location_id ?? WHOLE_BUSINESS,
      area: p.area,
      in_use_from: p.in_use_from!,
      cost_pence: p.expected_pence || p.cost_pence,
    }));
  const buying = buyingPlaces(places, year.whole, say("wholeBusiness"));
  const have = items.filter((i) => i.gone_on === null);
  const gone = items.filter((i) => i.gone_on !== null);
  const sum = ownedTotals(items);
  const result = (n: number | null) =>
    n === null
      ? undefined
      : n === 0
        ? t("items.even")
        : t(n > 0 ? "items.profit" : "items.loss", { amount: formatPence(Math.abs(n)) });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        {...head}
        actions={
          <DownloadMenu
            href={`${base}/download?what=items&property=${place ?? "all"}`}
            name={t("items.title")}
          />
        }
      />
      <FinanceTabs ws={ws} />
      {places.length > 1 ? (
        <MonthBar
          properties={[
            { value: "all", label: t("everyProperty") },
            ...places.map((p) => ({ value: p.id, label: p.name })),
          ]}
          property={place ?? "all"}
        />
      ) : null}
      <Answer
        figures={[
          { key: "count", label: t("items.count"), value: String(sum.count) },
          { key: "cost", label: t("items.cost"), value: pounds(sum.cost) },
          {
            key: "value",
            label: t("items.value"),
            value: pounds(sum.value),
            note: t("items.valueNote", { month }),
          },
          { key: "month", label: t("items.month"), value: pounds(sum.month) },
        ]}
      />
      <TintBox heading="h2" tone="mauve" title={t("items.title")} count={have.length || undefined}>
        {have.length ? null : (
          <BoxBody>
            <p>{t("items.none")}</p>
          </BoxBody>
        )}
        <OpenRows>
          {mayAsk ? (
            <OpenRow
              title={t("items.add")}
              open={sp.add !== undefined || (!have.length && !gone.length)}
            >
              <AssetForm
                key={items.length}
                orgSlug={slug}
                places={buying}
                purchases={purchases}
                listFrom={year.assets_from}
                start={add ?? undefined}
              />
            </OpenRow>
          ) : null}
          <ShowMoreRows as="ul" step={20} className="divide-border divide-y">
            {have.map((i) => (
              <li key={i.id}>
                <OpenRow
                  phoneFit
                  title={i.name}
                  meta={[
                    placeName(i.location_id),
                    `${t("owned.inUse")} ${formatDate(i.in_use_from)}`,
                    i.months_left
                      ? `${t("items.left")}: ${lifeWords(say, i.months_left)}`
                      : t("items.done"),
                  ].join(". ")}
                  word={pounds(i.value_pence)}
                >
                  <div className="flex flex-col gap-6">
                    <FactRows
                      phoneFit
                      className="border-t-0"
                      facts={[
                        { label: t("items.cost"), value: formatPence(i.cost_pence) },
                        { label: t("items.value"), value: formatPence(i.value_pence) },
                        { label: t("items.month"), value: formatPence(i.month_pence) },
                        {
                          label: t("worth.depreciation", { life: lifeWords(say, i.life_months) }),
                          value: formatPence(
                            Math.round((i.cost_pence - i.end_value_pence) / i.life_months),
                          ),
                        },
                      ]}
                    />
                    {i.caught_up_in ? (
                      <p className="text-muted-foreground">
                        {t("items.caughtUp", { month: formatMonth(i.caught_up_in) })}
                      </p>
                    ) : null}
                    {mayAsk ? (
                      <>
                        <section className="flex flex-col gap-3">
                          <h3 className="font-bold">{t("items.change")}</h3>
                          <AssetForm
                            key={i.seen}
                            orgSlug={slug}
                            places={buying}
                            purchases={[]}
                            item={i}
                            listFrom={year.assets_from!}
                          />
                        </section>
                        <section className="flex flex-col gap-3">
                          <h3 className="font-bold">{t("items.remove")}</h3>
                          <GoneForm orgSlug={slug} item={i} today={today} />
                        </section>
                      </>
                    ) : null}
                  </div>
                </OpenRow>
              </li>
            ))}
          </ShowMoreRows>
        </OpenRows>
      </TintBox>
      {gone.length ? (
        <TintBox heading="h2" tone="peach" title={t("items.gone")} count={gone.length}>
          <OpenRows>
            <ShowMoreRows as="ul" step={10} className="divide-border divide-y">
              {gone.map((i) => (
                <li key={i.id}>
                  <ActionRow
                    phoneFit
                    title={i.name}
                    meta={`${placeName(i.location_id)}. ${t("items.goneMeta", {
                      how: t(`items.goneWords.${i.gone_reason as "sold"}`),
                      date: formatDate(i.gone_on),
                    })}`}
                    word={result(i.result_pence)}
                    alert={(i.result_pence ?? 0) < 0}
                  >
                    {mayAsk ? <KeepForm orgSlug={slug} id={i.id} name={i.name} /> : null}
                  </ActionRow>
                </li>
              ))}
            </ShowMoreRows>
          </OpenRows>
        </TintBox>
      ) : null}
      {can(ws, "finance.view") && year.whole && place === null ? (
        <Check ws={ws} t={t} year={year.year} asked={sp} here={here} />
      ) : null}
      <p className="text-muted-foreground text-sm">{t("foot")}</p>
    </div>
  );
}

type T = Awaited<ReturnType<typeof getTranslations<"finance.capex">>>;

/** The list beside the accounts of a year: what was bought should be the same. */
async function Check({
  ws,
  t,
  year,
  asked,
  here,
}: {
  ws: Workspace;
  t: T;
  year: string;
  asked: Record<string, string | string[] | undefined>;
  here: string;
}) {
  const setup = await loadSetup(ws);
  const companies = setup.companies.filter((c) => !c.archived);
  const company = companies.find((c) => c.id === asked.company) ?? companies[0];
  if (!company) return null;
  const saved = await loadCapexCheck(ws, company.id, year);
  const sum = accountsCheck(saved);
  const td = await getTranslations("common.dates");
  const now = monthOf(londonToday());
  const thisYear = year <= now && now < addMonths(year, 12);
  const to = (o: { year?: string; company?: string }) =>
    `${here}?property=all&year=${o.year ?? year}&company=${o.company ?? company.id}#check`;
  const link = "text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline";
  return (
    <TintBox id="check" className="scroll-mt-24" heading="h2" tone="cream" title={t("check.title")}>
      <BoxBody>
        <p className="max-w-3xl">
          {t("check.hint", { company: company.name, month: formatMonth(year) })}
        </p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <DateSteps
            label={t("check.year")}
            previous={{ href: to({ year: addMonths(year, -12) }), label: td("previousYear") }}
            next={{ href: to({ year: addMonths(year, 12) }), label: td("nextYear") }}
            now={thisYear ? null : { href: to({ year: now }), label: td("thisYear") }}
          >
            {yearName(year)}
          </DateSteps>
          {companies
            .filter((c) => c.id !== company.id)
            .map((c) => (
              <Link key={c.id} href={to({ company: c.id })} className={link}>
                {c.name}
              </Link>
            ))}
        </div>
      </BoxBody>
      {sum ? (
        <>
          <FactRows
            phoneFit
            facts={[
              { label: t("check.list"), value: formatPence(saved.purchases) },
              { label: t("check.accounts"), value: formatPence(sum.bought) },
              {
                label: <strong>{t("check.difference")}</strong>,
                value: formatPence(Math.abs(sum.difference)),
                alert: sum.difference !== 0,
              },
            ]}
          />
          <BoxBody>
            <Alert tone={sum.difference === 0 ? "success" : "info"}>
              {t(sum.difference === 0 ? "check.agrees" : "check.differs")}
            </Alert>
          </BoxBody>
        </>
      ) : null}
      {saved.without_day ? (
        <BoxBody>
          <p>{t("check.without", { count: saved.without_day })}</p>
        </BoxBody>
      ) : null}
      {can(ws, "finance.manage") ? (
        <BoxBody>
          <CapexCheckForm
            key={`${company.id}${year}`}
            orgSlug={ws.organisation.slug}
            company={company.id}
            year={year}
            saved={saved}
          />
        </BoxBody>
      ) : null}
    </TintBox>
  );
}
