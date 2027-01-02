import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { can, getWorkspace } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { loadCashSetup } from "@/modules/finance/cash-load";
import { answered, openQuestion } from "@/modules/finance/cash-setup";
import {
  AccountForm,
  BalanceForm,
  CloseAccountForm,
  DaysForm,
  HmrcForm,
  LowestForm,
  PayDays,
  PlanForm,
  RatesForm,
  SalesFrom,
  TipsForm,
  VatForm,
} from "@/modules/finance/components/cash-forms";
import { Fold } from "@/modules/finance/components/fold";
import { pounds } from "@/modules/finance/dash-words";
import { bpToInput } from "@/modules/finance/money";
import { monthOptions } from "@/modules/finance/months";
import { cashGate } from "@/modules/finance/open";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.cash.setup");
  return { title: t("title") };
}

const LINK =
  "text-accent-text inline-flex min-h-11 items-center font-semibold underline underline-offset-4";

/** Short questions about the bank. Each can wait; what is not answered is named on the cash flow page. */
export default async function CashSetupPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/cash-flow/setup">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("finance.cash.setup");
  const tf = await getTranslations("finance");
  const tc = await getTranslations("finance.cash");
  const slug = ws.organisation.slug;
  const finance = `/app/${slug}/finance`;
  const base = `${finance}/cash-flow`;
  const gate = await cashGate(ws, { title: t("title"), next: `${base}/setup` });
  if (gate) return gate;

  const cash = await loadCashSetup(ws, sp.company);
  const { settings: s, today } = cash;
  const company = cash.company_id;
  const q = cash.companies.length > 1 && company ? `?company=${company}` : "";
  const done = answered(cash);
  // An address with a question opens that one; else the first that still waits.
  const step = typeof sp.step === "string" ? sp.step : openQuestion(cash);
  const at = { orgSlug: slug, company: company ?? "" };
  const row = (key: string, word: string | null) => ({
    id: key,
    open: step === key,
    title: t(`${key}.title` as "sales.title"),
    meta: t(`${key}.meta` as "sales.meta"),
    word: word ?? t("notYet"),
    phoneFit: true,
  });
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `${base}${q}`, label: tc("title") }}
        title={t(cash.balance ? "settingsTitle" : "title")}
        description={t("description")}
        actions={
          <Button asChild variant={cash.balance ? "primary" : "secondary"} size="lg">
            <Link href={`${base}${q}`}>{t("open")}</Link>
          </Button>
        }
      />
      <FinanceTabs ws={ws} />
      {!company ? (
        <EmptyState title={tf("noProperty")} />
      ) : (
        <>
          {cash.companies.length > 1 ? (
            <p className="font-semibold">
              {tf("cash.company")}: {cash.companies.find((c) => c.id === company)?.name}
            </p>
          ) : null}
          <TintBox
            heading="h2"
            tone="mauve"
            title={t("first")}
            count={t("firstCount", { n: Object.values(done).filter(Boolean).length })}
          >
            <OpenRows>
              <OpenRow
                {...row(
                  "balance",
                  cash.balance
                    ? t("balance.word", {
                        amount: pounds(cash.balance.pence),
                        day: formatDate(cash.balance.on_day),
                      })
                    : null,
                )}
              >
                <div className="flex flex-col gap-7">
                  {cash.to_sort.length ? (
                    <Alert tone="warning" live={false}>
                      {tc("sort.body", { names: cash.to_sort.join(", ") })}{" "}
                      {can(ws, "finance.manage") ? (
                        <Link href={`${finance}/setup/accounts`} className={LINK}>
                          {tc("sort.action")}
                        </Link>
                      ) : (
                        tc("sort.ask")
                      )}
                    </Alert>
                  ) : cash.accounts.length ? (
                    <BalanceForm
                      key={cash.accounts.map((a) => a.id).join()}
                      {...at}
                      accounts={cash.accounts}
                      today={today}
                    />
                  ) : null}
                  {cash.accounts.length ? (
                    <div className="divide-border border-border divide-y rounded-(--radius-box) border">
                      {cash.accounts.map((a) => (
                        <Fold key={a.id} title={t("balance.change", { name: a.name })}>
                          <AccountForm {...at} account={a} />
                          <CloseAccountForm {...at} account={a} />
                        </Fold>
                      ))}
                      <Fold key={`new-${cash.accounts.length}`} title={t("balance.addAnother")}>
                        <AccountForm {...at} />
                      </Fold>
                    </div>
                  ) : (
                    <section aria-label={t("balance.addTitle")} className="flex flex-col gap-3">
                      <h3 className="font-bold">{t("balance.addTitle")}</h3>
                      <AccountForm {...at} first />
                    </section>
                  )}
                </div>
              </OpenRow>
              <OpenRow {...row("sales", s.sales_from && t(`sales.word.${s.sales_from}`))}>
                <SalesFrom {...at} settings={s} />
              </OpenRow>
              <OpenRow
                {...row(
                  "pay",
                  s.pay_every && t(`pay.word.${s.pay_every}`, { day: s.pay_day ?? "" }),
                )}
              >
                <PayDays {...at} settings={s} />
              </OpenRow>
              <OpenRow
                {...row(
                  "plans",
                  t("plans.word", { n: cash.plans.filter((p) => p.kind !== "vat_return").length }),
                )}
              >
                <div className="flex flex-col gap-5">
                  <div>
                    <p>{t("plans.rent")}</p>
                    <Link className={LINK} href={`${finance}/costs?tab=monthly`}>
                      {t("plans.rentLink")}
                    </Link>
                  </div>
                  <section aria-label={t("plans.add")} className="flex flex-col gap-3">
                    <h3 className="font-bold">{t("plans.add")}</h3>
                    <PlanForm
                      key={cash.plans.length}
                      {...at}
                      kind="loan"
                      today={today}
                      months={monthOptions(today, 6, 6)}
                    />
                  </section>
                </div>
              </OpenRow>
              <OpenRow {...row("vat", s.vat_scheme && t(`vat.word.${s.vat_scheme}`))}>
                <div className="flex flex-col gap-5">
                  <VatForm {...at} settings={s} />
                  <div>
                    <p className="font-bold">{t("vat.known")}</p>
                    <p>{t("vat.knownBody")}</p>
                    <Link
                      className={LINK}
                      href={`${base}${q ? `${q}&` : "?"}new=plan&kind=vat_return`}
                    >
                      {t("vat.knownAction")}
                    </Link>
                  </div>
                </div>
              </OpenRow>
            </OpenRows>
          </TintBox>
          <TintBox heading="h2" tone="cream" title={t("exact")} count={t("exactCount")}>
            <OpenRows>
              <OpenRow {...row("lowest", s.lowest_pence === null ? null : pounds(s.lowest_pence))}>
                <LowestForm {...at} settings={s} />
              </OpenRow>
              <OpenRow
                {...row(
                  "hmrc",
                  s.hmrc_share_bp === null
                    ? null
                    : t("hmrc.word", { percent: bpToInput(s.hmrc_share_bp) }),
                )}
              >
                <HmrcForm {...at} settings={s} />
              </OpenRow>
              <OpenRow
                {...row("rates", Object.keys(s.sales_vat_bp).length ? t("rates.word") : null)}
              >
                <RatesForm {...at} settings={s} />
              </OpenRow>
              <OpenRow
                {...row("days", t("days.word", { card: s.card_days, supplier: s.supplier_days }))}
              >
                <DaysForm {...at} settings={s} />
              </OpenRow>
              <OpenRow
                {...row(
                  "tips",
                  cash.tips_use === "all"
                    ? t("tips.word")
                    : s.tips_owed_pence === null
                      ? null
                      : pounds(s.tips_owed_pence),
                )}
              >
                {cash.tips_use ? (
                  <p>
                    {t(`tips.held.${cash.tips_use}`)}{" "}
                    <Link
                      href={`/app/${slug}/finance/money-held`}
                      className="text-accent-text inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
                    >
                      {t("tips.open")}
                    </Link>
                  </p>
                ) : null}
                {cash.tips_use === "all" ? null : <TipsForm {...at} settings={s} today={today} />}
              </OpenRow>
            </OpenRows>
          </TintBox>
          <p className="text-muted-foreground max-w-3xl text-sm">{t("private")}</p>
        </>
      )}
    </div>
  );
}
