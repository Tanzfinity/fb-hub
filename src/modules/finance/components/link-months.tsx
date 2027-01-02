import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRow } from "@/components/ui/list-row";
import { BoxBody, FactRows, OpenRow } from "@/components/ui/open-row";
import { ShowMoreRows } from "@/components/ui/show-more";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { can, type Workspace } from "@/core/tenancy";
import { formatDateTime, londonToday } from "@/core/time";
import { differsSince } from "../link-compare";
import { isOld, type LinkReading, type ReadMonth } from "../link-read";
import { LINKS_PATH } from "../links";
import { formatMonth, monthOf } from "../months";
import { ReadNow } from "./link-read-now";

/** The address of one month of a company beside its accounting software. */
export const checkHref = (org: string, link: string, month: string) =>
  `/app/${org}/finance/import?accounts=${link}&month=${month.slice(0, 7)}`;

/** What was read of one company: each month, what has to be looked at first. */
export async function LinkMonths({
  ws,
  link,
  hidden,
}: {
  ws: Workspace;
  link: LinkReading;
  /** This person can't see pay, so the months are not there. */
  hidden: boolean;
}) {
  const t = await getTranslations("finance.links.figures");
  const months = link.months ?? [];
  const now = monthOf(londonToday());
  const settled = (m: ReadMonth) =>
    m.problem === null &&
    (m.state === "empty" ||
      (m.state === "locked" && !differsSince(m)) ||
      ((m.state === "same" || m.state === "left_out") && !m.parts.some((p) => p.not_matched > 0)));
  const first = months.filter((m) => !settled(m));
  const rest = months.filter(settled);
  const row = (m: ReadMonth) => {
    const open = m.parts.reduce((n, p) => n + p.not_matched, 0);
    const state = m.problem
      ? "problem"
      : m.state === "locked" && !differsSince(m)
        ? "closed"
        : m.state === "waiting" && m.blocked
          ? "blocked"
          : m.state === "waiting" && m.month >= now
            ? "running"
            : m.state;
    const used = state === "same" || state === "left_out";
    const left = Math.abs(m.parts.reduce((n, p) => n + p.left_out_pence, 0));
    const meta =
      state === "waiting" && m.parts.some((p) => p.state === "replaces")
        ? m.parts.some((p) => p.now_source === "file")
          ? t("stateMeta.spreadsheet")
          : t("stateMeta.replaces")
        : used && open
          ? t("stateMeta.sameOpen", { count: open })
          : state === "left_out" && left
            ? t("stateMeta.leftOutIs", { amount: formatPence(left) })
            : t(`stateMeta.${state}`);
    return (
      <li key={m.month}>
        <ListRow
          href={checkHref(ws.organisation.slug, link.link, m.month)}
          title={formatMonth(m.month)}
          fullTitle
          phoneFit
          meta={meta}
          status={{
            label: t(`state.${state}`),
            tone:
              state === "waiting"
                ? "warning"
                : used
                  ? "success"
                  : state === "empty" || state === "closed" || state === "running"
                    ? "neutral"
                    : "danger",
          }}
        />
      </li>
    );
  };
  const live = link.status === "connected" && link.off === null;
  const old = link.read_at !== null && isOld(link.read_at, new Date());
  const accounts = `/app/${ws.organisation.slug}${LINKS_PATH}`;
  const connect = can(ws, "integrations.manage");
  return (
    <TintBox heading="h2" tone="peach" title={t("box", { company: link.company_name })}>
      <FactRows
        phoneFit
        facts={[
          {
            label: t("readFact"),
            value: link.read_at
              ? [formatDateTime(link.read_at), old && t("old")].filter(Boolean).join(". ")
              : t("notYet"),
            alert: old,
          },
        ]}
      />
      <BoxBody>
        {link.blocked ? (
          <Alert tone="warning" live={false} title={t("blocked")}>
            {link.blocked}{" "}
            {connect ? (
              <Link href={accounts} className="font-semibold underline underline-offset-4">
                {t("toAccounts")}
              </Link>
            ) : null}
          </Alert>
        ) : null}
        {link.off ? (
          <Alert tone="warning" live={false}>
            {(await getTranslations("finance.links"))(`off.${link.off}`)}
          </Alert>
        ) : !live ? (
          <Alert tone="warning" live={false}>
            {t("signIn")}{" "}
            {connect ? (
              <Link href={accounts} className="font-semibold underline underline-offset-4">
                {t("toAccounts")}
              </Link>
            ) : null}
          </Alert>
        ) : link.problem && !link.reading ? (
          <Alert tone="warning" live={false}>
            {t(`problem.${link.problem}`)}{" "}
            {link.problem === "split_gone" && connect ? (
              <Link href={accounts} className="font-semibold underline underline-offset-4">
                {t("chooseSplit")}
              </Link>
            ) : null}
          </Alert>
        ) : null}
        {hidden ? <p>{t("hidden")}</p> : months.length === 0 ? <p>{t("nothingRead")}</p> : null}
        {live ? (
          <ReadNow
            orgSlug={ws.organisation.slug}
            link={link.link}
            name={link.company_name}
            reading={link.reading}
          />
        ) : null}
      </BoxBody>
      {first.length ? (
        <ShowMoreRows as="ul" className="divide-border border-border divide-y border-t">
          {first.map(row)}
        </ShowMoreRows>
      ) : null}
      {rest.length ? (
        <div className="border-border border-t">
          <OpenRow
            flush
            phoneFit
            title={t("others")}
            word={t("othersCount", { count: rest.length })}
          >
            <ul className="divide-border divide-y">{rest.map(row)}</ul>
          </OpenRow>
        </div>
      ) : null}
    </TintBox>
  );
}
