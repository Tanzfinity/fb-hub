import type { Metadata } from "next";
import { CalendarClock, Coins, HandCoins, TrendingDown, Wallet } from "lucide-react";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { StatTile, StatTileRow } from "@/components/ui/stat-tile";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { listTeam } from "@/core/people";
import { byName } from "@/core/people-search";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { AskPayForm } from "@/modules/hr/components/ask-pay-form";
import { PayBands, TipsBox, type PayBandsData } from "@/modules/hr/components/pay-bands";
import { PayRequestRow, ratePhrase } from "@/modules/hr/components/pay-request-row";
import { decidePay } from "@/modules/hr/pay-request-actions";
import { openRequests, type PayRequest } from "@/modules/hr/pay-groups";
import type { PayWaiting } from "@/modules/hr/pay-run";
import { monthName, nextTips, type TipsPage } from "@/modules/hr/tips";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.payBands");
  return { title: t("title") };
}

const VIEWS = ["bonuses", "bands", "changes", "decided"] as const;

/**
 * Bonuses, pay changes and pay bands. Open to whoever may ask or decide; bands, tips and the sums that wait for a
 * payroll file only with pay.manage. The database sends each reader only what they may see.
 */
export default async function PayBandsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/staff/pay/bands">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  requireModule(ws, "hr_pay");
  const pay = can(ws, "pay.manage");
  const reviews = can(ws, "staff.reviews");
  if (!pay && !reviews && !can(ws, "hr.approve")) notFound();
  const t = await getTranslations("hr.payBands");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}`;
  const self = `${base}/staff/pay/bands`;
  const views = VIEWS.filter((v) => v !== "bands" || pay);
  const view = views.find((v) => v === sp.view) ?? "bonuses";
  const header = (
    <PageHeader
      title={t("title")}
      description={t("description")}
      actions={
        <>
          {pay ? (
            <Button asChild variant="secondary">
              <Link href={`${self}?view=bands#band`}>{t("changeBands")}</Link>
            </Button>
          ) : null}
          {pay || reviews ? (
            <Button asChild>
              <Link href={`${self}?ask=1#ask`}>{t("askBonus")}</Link>
            </Button>
          ) : null}
        </>
      }
    />
  );
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        {header}
        <MfaRequired next={view === "bonuses" ? self : `${self}?view=${view}`} />
      </div>
    );
  const supabase = await createClient();
  const org = ws.organisation.id;
  const today = londonToday();
  const [requestsRes, bandsRes, tipsRes, waitingRes, team, { properties }] = await Promise.all([
    supabase.rpc("pay_requests", { p_org: org }),
    pay ? supabase.rpc("pay_bands", { p_org: org }) : null,
    pay ? supabase.rpc("pay_tips", { p_org: org }) : null,
    pay ? supabase.rpc("pay_extras_waiting", { p_org: org, p_to: today, p_location: null }) : null,
    listTeam(ws),
    getCurrentProperty(ws),
  ]);
  if (requestsRes.error || bandsRes?.error || tipsRes?.error || waitingRes?.error)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Alert tone="danger">{t("failed")}</Alert>
      </div>
    );
  const requests = requestsRes.data as unknown as PayRequest[];
  const bands = (bandsRes?.data ?? null) as unknown as PayBandsData | null;
  const tips = (tipsRes?.data ?? null) as unknown as TipsPage | null;
  const waiting = (waitingRes?.data ?? null) as unknown as PayWaiting | null;
  const bonuses = openRequests(requests, "bonus");
  const changes = openRequests(requests, "rate");
  const decided = requests.filter((r) => r.state !== "waiting" && r.state !== "sent_back");
  const due = tips ? nextTips(tips.periods, today) : null;
  const people = team
    .filter((p) => p.membershipId !== ws.membershipId && (pay ? p.inHrReach : p.inReach))
    .sort(byName)
    .map((p) => ({ id: p.membershipId, name: p.name }));

  return (
    <div className="flex flex-col gap-6">
      {header}
      {/* Four long sums do not fit side by side on a tablet: two rows of two there. */}
      <StatTileRow className="sm:max-lg:grid-cols-2 sm:max-lg:divide-x-0">
        <StatTile
          icon={HandCoins}
          label={t("stats.bonuses")}
          value={formatPence(bonuses.total)}
          footnote={t("stats.bonusesNote", { n: bonuses.open.length, yours: bonuses.yours })}
        />
        <StatTile
          icon={CalendarClock}
          label={t("stats.changes")}
          value={changes.open.length}
          footnote={t("stats.changesNote")}
        />
        {bands ? (
          <StatTile
            icon={TrendingDown}
            label={t("stats.below")}
            value={bands.below.length}
            footnote={t("stats.belowNote", { n: bands.with_band })}
          />
        ) : null}
        {tips ? (
          <StatTile
            icon={Coins}
            label={
              due
                ? t("stats.tips", { date: formatDate(due.payBy).slice(0, 5) })
                : t("stats.tipsNone")
            }
            value={formatPence(due?.pence ?? 0)}
            footnote={
              due ? t("stats.tipsNote", { month: monthName(due.month) }) : t("stats.tipsNoneNote")
            }
          />
        ) : null}
      </StatTileRow>
      <LinkTabs
        label={t("title")}
        tabs={views.map((v) => ({
          href: v === "bonuses" ? self : `${self}?view=${v}`,
          label: t(`tabs.${v}`),
          active: v === view,
        }))}
      />
      {view === "bonuses" ? (
        <>
          <TintBox heading="h2" tone="peach" title={t("waiting")} count={bonuses.open.length}>
            {bonuses.open.length ? (
              <>
                <OpenRows>
                  {bonuses.open.map((r) => (
                    <PayRequestRow key={`${r.id}-${r.version}`} r={r} orgSlug={slug} base={base} />
                  ))}
                </OpenRows>
                <FactRows
                  phoneFit
                  facts={[{ label: t("total"), value: formatPence(bonuses.total) }]}
                />
              </>
            ) : (
              <EmptyState title={t("noneBonus")} />
            )}
            {bonuses.canDecide.length > 1 ? (
              <BoxBody>
                <ActionForm action={decidePay}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="decision" value="approve" />
                  {bonuses.canDecide.map((r) => (
                    <input key={r.id} type="hidden" name="request" value={`${r.id}:${r.version}`} />
                  ))}
                  <SubmitButton className="self-start whitespace-normal max-md:h-auto max-md:min-h-12 max-md:w-full max-md:py-2">
                    {t("approveN", {
                      n: bonuses.canDecide.length,
                      amount: formatPence(bonuses.canDecideTotal),
                    })}
                  </SubmitButton>
                </ActionForm>
              </BoxBody>
            ) : null}
          </TintBox>
          {pay || reviews ? (
            <TintBox heading="h2" tone="mauve" title={t("askBonusTitle")}>
              <OpenRows>
                <OpenRow
                  key={String(sp.ask)}
                  id="ask"
                  title={t("askBonus")}
                  meta={t("askMeta")}
                  open={sp.ask === "1"}
                  phoneFit
                >
                  <AskPayForm orgSlug={slug} kind="bonus" people={people} today={today} />
                </OpenRow>
              </OpenRows>
            </TintBox>
          ) : null}
          {waiting && (waiting.bonuses || waiting.tips) ? (
            <TintBox heading="h2" tone="cream" title={t("stats.waitingFile")}>
              <FactRows
                phoneFit
                facts={[
                  waiting.bonuses
                    ? { label: t("tabs.bonuses"), value: formatPence(waiting.bonus_pence) }
                    : null,
                  waiting.tips
                    ? { label: t("tipsBox"), value: formatPence(waiting.tips_pence) }
                    : null,
                ]}
              />
              <BoxBody>
                <Button asChild variant="secondary" className="self-start max-md:w-full">
                  <Link href={`${base}/staff/pay?view=payroll`}>
                    <Wallet aria-hidden /> {t("toPayroll")}
                  </Link>
                </Button>
              </BoxBody>
            </TintBox>
          ) : null}
          {tips ? (
            <TipsBox
              base={base}
              line={
                due
                  ? t("tipsLine", {
                      month: monthName(due.month),
                      amount: formatPence(due.pence),
                      date: formatDate(due.payBy),
                    })
                  : null
              }
            />
          ) : null}
        </>
      ) : null}
      {view === "bands" && bands ? (
        <PayBands data={bands} base={base} orgSlug={slug} places={properties} today={today} />
      ) : null}
      {view === "changes" ? (
        <>
          <TintBox
            heading="h2"
            tone="peach"
            title={t("waitingChanges")}
            count={changes.open.length}
          >
            {changes.open.length ? (
              <OpenRows>
                {changes.open.map((r) => (
                  <PayRequestRow key={`${r.id}-${r.version}`} r={r} orgSlug={slug} base={base} />
                ))}
              </OpenRows>
            ) : (
              <EmptyState title={t("noneChange")} />
            )}
          </TintBox>
          {pay ? (
            <TintBox heading="h2" tone="mauve" title={t("askChange")}>
              <BoxBody>
                <AskPayForm orgSlug={slug} kind="rate" people={people} today={today} />
              </BoxBody>
            </TintBox>
          ) : null}
        </>
      ) : null}
      {view === "decided" ? (
        <ListRows title={t("decidedList")} count={decided.length}>
          {decided.length ? (
            decided.map((r) => (
              <ListRow
                key={r.id}
                title={r.name}
                fullTitle
                phoneFit
                meta={[
                  r.kind === "bonus"
                    ? r.reason
                    : t("rateNew", {
                        new: ratePhrase(t, r.pence, r.pay_type),
                        date: formatDate(r.from),
                      }),
                  r.decided_by && r.decided_at
                    ? t("by", {
                        state: t(`states.${r.state}`),
                        name: r.decided_by,
                        date: formatDate(r.decided_at),
                      })
                    : t(`states.${r.state}`),
                  r.kind === "bonus" && r.state === "approved"
                    ? r.in_file
                      ? r.file_to
                        ? t("inFile", { date: formatDate(r.file_to) })
                        : t("inOldFile")
                      : t("noFile")
                    : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
                trailing={<span className="font-bold">{formatPence(r.pence)}</span>}
              />
            ))
          ) : (
            <EmptyState title={t("noneDecided")} />
          )}
        </ListRows>
      ) : null}
      <p className="text-muted-foreground text-sm">{t("footer")}</p>
    </div>
  );
}
