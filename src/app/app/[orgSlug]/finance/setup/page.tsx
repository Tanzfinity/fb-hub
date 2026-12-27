import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getIntegration } from "@/app/integrations/integrations";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, type Workspace } from "@/core/tenancy";
import { londonToday } from "@/core/time";
import { AddProperty } from "@/modules/finance/components/add-property";
import { OverviewForm } from "@/modules/finance/components/overview-form";
import { AssetsFromForm } from "@/modules/finance/components/asset-list";
import { PaymentsFromForm } from "@/modules/finance/components/payments-from-form";
import { MonthBar } from "@/modules/finance/components/month-bar";
import {
  LineForm,
  SourceForm,
  SourceHistory,
  StepForm,
} from "@/modules/finance/components/setup-forms";
import { loadSetup } from "@/modules/finance/data";
import { monthOf, monthOptions } from "@/modules/finance/months";
import { SetupSwitch } from "@/modules/finance/components/setup-switch";
import { financeGate } from "@/modules/finance/open";
import { WHOLE_BUSINESS } from "@/modules/finance/schemas";
import {
  costLines,
  FIGURES,
  lineStateAt,
  locationsFor,
  nextStep,
  isPayLine,
  ownerChoices,
  payLines,
  setupSteps,
  sourceAt,
  type FinanceLocation,
  type FinanceSetup,
  type Figure,
  type Owner,
} from "@/modules/finance/setup";
import type { LineKey } from "@/modules/finance/statement";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.setup");
  return { title: t("title") };
}

/**
 * The set-up, one question at a time (`?step=`). Each answer is saved on its own and remembered, so it can be left and
 * carried on by anyone who manages Finance. Someone who covers one property is asked only about that property.
 */
export default async function FinanceSetupPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/setup">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("finance.setup");
  const tf = await getTranslations("finance");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/finance/setup`;
  const gate = await financeGate(ws, "finance.manage", { title: t("title"), next: base });
  if (gate) return gate;

  const setup = await loadSetup(ws);
  const steps = setupSteps(setup);
  const step = steps.find((s) => s === sp.step) ?? nextStep(setup) ?? steps[0];
  const finished = setup.settings.set_up_at !== null;
  const list = step === "sources" || step === "costs";
  const properties = locationsFor(setup, sp.property);
  const places = [
    ...properties.map((l) => ({ value: l.id, label: l.name })),
    ...(step === "costs" && setup.whole_business
      ? [{ value: WHOLE_BUSINESS, label: tf("wholeBusiness") }]
      : []),
  ];
  const place = places.find((p) => p.value === sp.property)?.value ?? places[0]?.value;
  const location = properties.find((l) => l.id === place);
  /** Choices that no figure waits for, beside the questions. */
  const extra = setup.whole_business
    ? (["payments", "owned", "overview"] as const).find((k) => k === sp.step)
    : undefined;
  // A property manager's answers save one by one; only the whole business has questions to tick off.
  const form = setup.whole_business ? (
    <StepForm
      key={step}
      orgSlug={slug}
      step={step}
      settings={setup.settings}
      seesPay={setup.sees_pay}
      finished={finished}
    />
  ) : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={<SetupSwitch ws={ws} at="setup" />}
      />
      <FinanceTabs ws={ws} />
      <LinkTabs
        label={t("stepsLabel")}
        tabs={[
          ...steps.map((s) => ({
            href: `${base}?step=${s}${list && location ? `&property=${location.id}` : ""}`,
            label: t(`steps.${s}`),
            active: s === step && !extra,
          })),
          ...(setup.whole_business
            ? (["payments", "owned", "overview"] as const).map((k) => ({
                href: `${base}?step=${k}`,
                label: t(`${k}.tab`),
                active: extra === k,
              }))
            : []),
        ]}
      />
      {extra === "overview" ? (
        <Screens ws={ws} setup={setup} />
      ) : extra === "payments" ? (
        <TintBox heading="h2" tone="mauve" title={t("payments.title")}>
          <BoxBody>
            <p className="max-w-3xl">{t("payments.hint")}</p>
            <PaymentsFromForm
              orgSlug={slug}
              from={setup.settings.payments_from}
              months={monthOptions(londonToday(), 24, 0)}
            />
          </BoxBody>
        </TintBox>
      ) : extra === "owned" ? (
        <TintBox heading="h2" tone="mauve" title={t("owned.title")}>
          <BoxBody>
            <p className="max-w-3xl">{t("owned.hint")}</p>
            <AssetsFromForm
              orgSlug={slug}
              from={setup.settings.assets_from}
              months={monthOptions(londonToday(), 24, 0)}
            />
          </BoxBody>
        </TintBox>
      ) : (
        <>
          <TintBox
            heading="h2"
            tone="mauve"
            title={t(`ask.${step}`)}
            count={
              finished || !setup.whole_business
                ? undefined
                : t("stepOf", { n: steps.indexOf(step) + 1, total: steps.length })
            }
          >
            <BoxBody>
              <p className="max-w-3xl">{t(`hint.${step}`)}</p>
              {step === "people" && can(ws, "roles.manage") ? (
                <Link
                  href={`/app/${slug}/settings/roles`}
                  className="inline-flex min-h-11 items-center self-start font-semibold underline underline-offset-4"
                >
                  {t("roles")}
                </Link>
              ) : null}
              {list ? null : form}
            </BoxBody>
          </TintBox>
          {list && properties.length === 0 ? (
            setup.whole_business ? (
              <AddProperty ws={ws} />
            ) : (
              <EmptyState title={tf("noProperty")} />
            )
          ) : null}
          {list && place ? (
            <>
              <MonthBar href={() => base} properties={places} property={place} hidden={{ step }} />
              {step === "sources" && location ? (
                <Sources ws={ws} setup={setup} location={location} orgSlug={slug} />
              ) : null}
              {step === "costs" ? <Costs setup={setup} location={location} orgSlug={slug} /> : null}
              {/* Without a property there is nothing to say "done" to. */}
              {properties.length ? form : null}
            </>
          ) : null}
        </>
      )}
    </div>
  );
}

async function Screens({ ws, setup }: { ws: Workspace; setup: FinanceSetup }) {
  const t = await getTranslations("finance.setup.overview");
  const supabase = await createClient();
  const { data: roles, error } = await supabase
    .from("roles")
    .select("id, name, role_permissions!inner(permission_key)")
    .eq("organisation_id", ws.organisation.id)
    .eq("role_permissions.permission_key", "finance.view")
    .is("archived_at", null)
    .order("name");
  if (error) throw new Error(`The roles did not load (${error.code})`);
  return (
    <TintBox heading="h2" tone="mauve" title={t("title")}>
      <BoxBody>
        <p className="max-w-3xl">{t("hint")}</p>
        <OverviewForm
          orgSlug={ws.organisation.slug}
          settings={setup.settings}
          roles={roles.map(({ id, name }) => ({ id, name }))}
        />
      </BoxBody>
    </TintBox>
  );
}

async function Sources({
  ws,
  setup,
  location,
  orgSlug,
}: {
  ws: Workspace;
  setup: FinanceSetup;
  location: FinanceLocation;
  orgSlug: string;
}) {
  const t = await getTranslations("finance.setup");
  const tf = await getTranslations("finance");
  const today = londonToday();
  const months = monthOptions(today, 24, 12);
  const tillName = (key: string) => getIntegration(key)?.name ?? key.replaceAll("_", " ");
  const words = (owner: Owner, provider: string | null) =>
    provider
      ? t("nowProvider", { source: tf(`owners.${owner}`), provider: tillName(provider) })
      : tf(`owners.${owner}`);
  const now = (figure: Figure) => {
    const source = location.sources[figure];
    if (!source) return undefined;
    const said = words(source.owner, source.provider);
    if (!source.chosen) return t("notChosenMeta", { source: said });
    return source.connected || source.owner === "none" ? said : t("notConnected", { source: said });
  };
  return (
    <TintBox heading="h2" tone="peach" title={t("sourceTitle", { property: location.name })}>
      <OpenRows>
        {FIGURES.map((figure) => {
          const current = sourceAt(location, figure, today);
          const choices = location.choices.filter((c) => c.figure === figure);
          // The database refuses it too: the total before and after would tell one person's pay.
          if (isPayLine(figure) && !setup.sees_pay)
            return (
              <OpenRow
                phoneFit
                key={`${location.id}-${figure}`}
                title={tf(`figures.${figure}`)}
                meta={now(figure)}
                word={current ? undefined : t("notChosen")}
              >
                <p className="text-muted text-sm">{t("payAccessOnly")}</p>
              </OpenRow>
            );
          return (
            <OpenRow
              phoneFit
              // A change of property or a saved choice starts the form again.
              key={`${location.id}-${figure}-${JSON.stringify(choices)}-${current?.from_day}`}
              title={tf(`figures.${figure}`)}
              meta={now(figure)}
              word={current ? undefined : t("notChosen")}
            >
              <SourceForm
                orgSlug={orgSlug}
                locationId={location.id}
                figure={figure}
                owners={ownerChoices(figure, ws.enabledModules, current?.owner)}
                current={current?.owner ?? null}
                provider={current?.provider ?? null}
                since={current?.from_day ?? null}
                providers={location.providers.map((value) => ({ value, label: tillName(value) }))}
                months={months}
              />
              <SourceHistory
                orgSlug={orgSlug}
                locationId={location.id}
                figure={figure}
                choices={choices.map((c) => ({
                  from_day: c.from_day,
                  words: words(c.owner, c.provider),
                }))}
              />
            </OpenRow>
          );
        })}
      </OpenRows>
    </TintBox>
  );
}

async function Costs({
  setup,
  location,
  orgSlug,
}: {
  setup: FinanceSetup;
  /** None: the costs of the business itself. */
  location?: FinanceLocation;
  orgSlug: string;
}) {
  const t = await getTranslations("finance.setup");
  const tf = await getTranslations("finance");
  const today = londonToday();
  const month = monthOf(today);
  const months = monthOptions(today, 24, 12);
  const place = location?.id ?? WHOLE_BUSINESS;
  const saved = location?.line_choices ?? setup.line_choices;
  const lines = costLines(setup).filter((l) =>
    location ? l.key !== "tax" : l.section === "below",
  );
  const groups = location
    ? [
        { key: "needed", title: t("costsNeeded"), lines: lines.filter((l) => l.needed) },
        { key: "other", title: t("costsOther"), lines: lines.filter((l) => !l.needed) },
        { key: "pay", title: t("costsPay"), lines: payLines(setup) },
      ]
    : [{ key: "business", title: t("costsBusiness"), lines }];
  const shown = groups.filter((g) => g.lines.length > 0);
  return shown.map((group) => (
    <TintBox
      key={`${place}-${group.key}`}
      heading="h2"
      tone={group.key === "other" || group.key === "pay" ? "cream" : "peach"}
      title={location ? t("costsAt", { group: group.title, property: location.name }) : group.title}
      description={
        group.key === "pay" ? t("costsPayHint") : location ? undefined : t("costsBusinessHint")
      }
    >
      <OpenRows>
        {group.lines.map((line) => {
          const state = lineStateAt(saved, line.key, month);
          const history = saved.filter((c) => c.line === line.key);
          return (
            <OpenRow
              phoneFit
              key={`${line.key}-${JSON.stringify(history)}`}
              title={tf(`lines.${line.key as LineKey}` as "lines.rent")}
              meta={state === "used" ? undefined : t(`states.${state}`)}
              word={
                state === "used" && ["needed", "business"].includes(group.key)
                  ? t("states.used")
                  : undefined
              }
            >
              <LineForm
                orgSlug={orgSlug}
                place={place}
                line={line.key}
                state={state}
                months={months}
                since={history.filter((c) => c.from_month <= month).at(-1)?.from_month ?? null}
                history={history}
              />
            </OpenRow>
          );
        })}
      </OpenRows>
    </TintBox>
  ));
}
