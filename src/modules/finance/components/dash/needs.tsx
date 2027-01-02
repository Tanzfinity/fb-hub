import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import type { Workspace } from "@/core/tenancy";
import { can } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { firstBelow } from "../../cash-flow";
import { canApproveIt, loadToApprove } from "../../bill-load";
import { againstWords, cellPounds, largestLine, pounds } from "../../dash-words";
import { loadWaiting } from "../../link-figure-load";
import { LINKS_PATH } from "../../links";
import { formatMonth, monthOf } from "../../months";
import { accountsNeeds, changedSinceUsed, needsYou, type Need } from "../../needs-you";
import { groupOf } from "../../overview";
import type { MonthPicture } from "../../picture-load";
import { type Say } from "../../pl-words";
import type { BudgetHead } from "../../budget";
import type { FinanceSetup } from "../../setup";
import { checkHref } from "../link-months";
import type { Money } from "./money-boxes";

const lineName = (t: Say, key: string) => t(key === "pay" ? "pl.rows.pay" : `lines.${key}`);

/** Profit and every cost that is worse than its budget, then what somebody has to do. Each opens what it is about. */
export async function NeedsYou({
  t,
  ws,
  setup,
  loaded,
  place,
  month,
  open,
  budgets,
  base,
  cash = null,
}: {
  t: Say;
  ws: Workspace;
  setup: FinanceSetup;
  loaded: MonthPicture;
  place: string | null;
  month: string;
  open: boolean;
  budgets: BudgetHead[];
  base: string;
  cash?: Money["cash"];
}) {
  const from = setup.settings.needs_you_from_pence;
  const ym = month.slice(0, 7);
  const names = new Map(
    [...setup.locations, ...setup.closed_locations].map((l) => [l.id, l.name] as const),
  );
  const nameOf = (id: string | null) => (id === null ? t("wholeBusiness") : (names.get(id) ?? ""));
  const several = place === null && loaded.places.length > 1;
  const compared = [
    ...loaded.places.map((p) => ({ id: p.id as string | null, picture: p.picture })),
    ...(loaded.central ? [{ id: null, picture: loaded.central }] : []),
    // With accounts of the whole business there are no properties, and the central costs are the whole of it.
    ...(loaded.places.length === 0 && !loaded.central
      ? [{ id: null, picture: loaded.picture }]
      : []),
  ].filter((p) => p.picture.kind !== "so_far");
  const { list, more } = needsYou(
    compared.map(({ id, picture }) => ({ id, now: picture.now, plan: picture.plan })),
    from,
  );
  const metaOf = (n: Need) => {
    const { now, plan, kind } = compared.find((p) => p.id === n.placeId)!.picture;
    if (n.key === "ebitda")
      return t(kind === "expected" ? "dash.needs.ebitdaExpected" : "dash.needs.ebitdaIs", {
        amount: cellPounds(t, groupOf(now, "ebitda")),
        budget: cellPounds(t, groupOf(plan!, "ebitda")),
      });
    const line = largestLine(now, plan!, n.key);
    return line
      ? t("dash.needs.line", { line: lineName(t, line.line), amount: pounds(line.pence) })
      : undefined;
  };
  const at = (id: string | null, what: string) =>
    several ? t("dash.needs.at", { place: nameOf(id), what }) : what;
  const covered = (id: string | null) => place === null || id === place;
  const { gaps } = loaded;
  const low =
    cash && cash.spare !== null && cash.spare < 0
      ? firstBelow(cash.weeks, cash.flow.settings.lowest_pence!)
      : null;
  const bills = can(ws, "finance.approve_bills")
    ? (await loadToApprove(ws, place)).filter(canApproveIt)
    : [];
  // Not being able to ask is no reason to leave the rest of the list out.
  const waiting = await loadWaiting(ws).catch(() => null);
  const accounts = accountsNeeds(waiting, monthOf(londonToday()));
  // first the new figures, then the closing
  const since = changedSinceUsed(waiting, month);
  const rows = [
    ...(low
      ? [
          {
            key: "cash",
            href: `${base}/cash-flow`,
            title: t("dash.money.low"),
            meta: t("dash.money.lowMeta", { week: formatDate(low.start) }),
            word: t("dash.money.lowWord", { amount: pounds(Math.ceil(-cash!.spare! / 100) * 100) }),
            tone: "danger" as const,
          },
        ]
      : []),
    ...list.map((n) => ({
      key: `${n.placeId}-${n.key}`,
      href: `${base}/profit-and-loss?month=${ym}&property=${n.placeId ?? "all"}`,
      title: at(n.placeId, t(`dash.needs.${n.key}`)),
      meta: metaOf(n),
      word: againstWords(t, n.key, n.key === "ebitda" ? -n.pence : n.pence),
      tone: "danger" as const,
    })),
    ...[...gaps.counts]
      .filter(([id]) => covered(id))
      .map(([id, count]) => ({
        key: `missing-${id}`,
        href: "#missing",
        title: t("overview.missing"),
        meta: nameOf(id),
        word: t("overview.missingCount", { count }),
        tone: "warning" as const,
      })),
    ...accounts.map((n) => ({
      key: `accounts-${n.kind}-${n.link}`,
      href: n.month
        ? checkHref(ws.organisation.slug, n.link, n.month)
        : n.kind === "signIn" && can(ws, "integrations.manage")
          ? `/app/${ws.organisation.slug}${LINKS_PATH}`
          : `${base}/import`,
      title: t(`links.figures.needs.${n.kind}`),
      meta: n.month
        ? t(n.more ? "links.figures.needs.more" : "links.figures.needs.meta", {
            company: n.company,
            month: formatMonth(n.month),
            count: n.more,
          })
        : n.company,
      word: t(`links.figures.needs.${n.kind}Word`),
      tone: "warning" as const,
    })),
    ...(bills.length
      ? [
          {
            key: "bills",
            href: bills.length === 1 ? `${base}/costs/${bills[0].id}` : `${base}/costs`,
            title: t("dash.needs.bills", { n: bills.length }),
            meta: t("dash.needs.billsMeta"),
            word: t("dash.needs.billsWord"),
            tone: "warning" as const,
          },
        ]
      : []),
    ...budgets
      .filter((b) => b.status === "sent" && covered(b.location_id))
      .map((b) => ({
        key: b.id,
        href: `${base}/budgets/${b.id}`,
        title: t("overview.approve"),
        meta: t("overview.approveMeta", { name: b.name, place: nameOf(b.location_id) }),
        word: t("overview.approveWord"),
        tone: "warning" as const,
      })),
    ...(!open &&
    gaps.complete &&
    loaded.month.current &&
    can(ws, "finance.bills") &&
    loaded.closable
      ? // Without the whole business each property is closed on its own page.
        (place === null && !setup.whole_business ? loaded.places.map((p) => p.id) : [place])
          .filter((id) => !since.includes(id))
          .map((id) => ({
            key: `close-${id}`,
            href: `${base}/profit-and-loss?month=${ym}&property=${id ?? "all"}#close-month`,
            title: at(id, t("overview.close")),
            meta: t("overview.closeMeta", { month: formatMonth(month) }),
            word: t("overview.closeWord"),
            tone: "warning" as const,
          }))
      : []),
  ];
  if (!rows.length)
    return (
      <TintBox heading="h2" tone="peach" title={t("dash.needs.title")}>
        <BoxBody>
          <p>{t("dash.needs.none", { month: formatMonth(month) })}</p>
        </BoxBody>
      </TintBox>
    );
  return (
    <div className="flex flex-col gap-2">
      <ListRows
        title={t("dash.needs.title")}
        count={list.length > 1 ? t("dash.needs.count", { count: rows.length }) : rows.length}
        tone="peach"
      >
        {rows.map((n) => (
          <ListRow
            key={n.key}
            href={n.href}
            title={n.title}
            meta={n.meta}
            status={{ label: n.word, tone: n.tone }}
            fullTitle
            phoneFit
          />
        ))}
      </ListRows>
      {compared.length ? (
        <p className="text-muted-foreground px-1 text-sm">
          {[
            more > 0 && t(several ? "dash.needs.more" : "dash.needs.moreHere", { count: more }),
            t("dash.needs.from", { amount: pounds(from) }),
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      ) : null}
    </div>
  );
}
