import { getTranslations } from "next-intl/server";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { formatPence } from "@/core/money";
import type { Workspace } from "@/core/tenancy";
import { londonToday } from "@/core/time";
import { loadRows } from "../data";
import { closedDifference, differsSince, hereOf, isUnlike, mayDo } from "../link-compare";
import { loadReadAccounts } from "../link-figure-load";
import type { LinkReading, ReadMonth } from "../link-read";
import { formatMonth, monthOf } from "../months";
import { accountLines, locationsIn, type FinanceSetup } from "../setup";
import { LinkFigures, type PlaceOfMonth } from "./link-figures";
import { checkHref } from "./link-months";

/** One month of a company beside its accounting software: what stops it, then the figures (link-figures.tsx). */
export async function LinkMonth({
  ws,
  setup,
  link,
  month,
  first,
}: {
  ws: Workspace;
  setup: FinanceSetup;
  link: LinkReading;
  month: ReadMonth;
  /** The place chosen at the top of Taventra Hub. */
  first: string | null;
}) {
  const t = await getTranslations("finance.links.figures");
  const tf = await getTranslations("finance");
  const words = formatMonth(month.month);
  const names = new Map([...setup.locations, ...setup.closed_locations].map((l) => [l.id, l.name]));
  const nameOf = (p: { location: string | null; part: boolean }) =>
    p.location !== null
      ? (names.get(p.location) ?? t("gonePlace"))
      : p.part
        ? t("rest")
        : tf("wholeBusiness");
  const parts = month.parts;
  const shut = parts.filter(
    // a property that is no longer there blocks the month, which says so itself
    (p) => p.state === "closed" && names.has(p.location ?? ""),
  );
  const blocked = link.blocked ?? month.blocked;
  const locked = parts.filter((p) => p.state === "locked");
  const problem =
    month.problem === "does_not_add_up"
      ? t(parts.length ? "notAddingKept" : "notAdding", {
          amount: formatPence(Math.abs(month.difference_pence ?? 0)),
        })
      : month.problem === "unreadable"
        ? t(parts.length ? "unreadableKept" : "unreadable")
        : null;
  const notes = (
    <>
      {problem ? (
        <Alert tone="warning" live={false}>
          {problem}
        </Alert>
      ) : null}
      {blocked ? (
        <Alert tone="warning" live={false} title={t("blocked")}>
          {blocked}
        </Alert>
      ) : null}
      {shut.length && !blocked ? (
        <Alert tone="warning" live={false}>
          {t("closedProperty", { places: shut.map(nameOf).join(", ") })}
        </Alert>
      ) : null}
    </>
  );
  if (!parts.length)
    return (
      <>
        {notes}
        {problem ? null : (
          <EmptyState
            title={t(month.state === "not_read" ? "notReadMonth" : "emptyMonth", { month: words })}
          />
        )}
      </>
    );

  const [accounts, data] = await Promise.all([
    loadReadAccounts(ws, month.read),
    loadRows(ws, null, month.month, month.month),
  ]);
  const inUse = locationsIn(setup, month.month).map((l) => l.id);
  const companies = setup.companies.filter((c) => !c.archived).length;
  const places: PlaceOfMonth[] = parts.map((p) => ({
    ...p,
    name: nameOf(p),
    here: hereOf(data?.rows ?? [], p, inUse),
    unlike: isUnlike(p, companies),
    lines: accountLines(setup, p.location),
  }));
  const by = closedDifference({ parts: locked });
  return (
    <>
      {notes}
      {locked.length ? (
        <Alert tone="warning" live={false} title={t("lockedTitle")}>
          {t(!differsSince(month) ? "lockedOwn" : by === null ? "lockedPlain" : "locked", {
            places: locked.map(nameOf).join(", "),
            amount: formatPence(Math.abs(by ?? 0)),
          })}{" "}
          <Link
            href={`/app/${ws.organisation.slug}/finance/profit-and-loss?month=${month.month.slice(0, 7)}&property=${locked.length === 1 && locked[0].location ? locked[0].location : "all"}#close-month`}
            className="font-semibold underline underline-offset-4"
          >
            {t("reopen")}
          </Link>
        </Alert>
      ) : null}
      {data ? null : (
        <Alert tone="warning" live={false}>
          {t("noHere")}
        </Alert>
      )}
      <LinkFigures
        // What was chosen starts again when what was read or saved is different.
        key={`${month.read} ${month.seen}`}
        orgSlug={ws.organisation.slug}
        read={month.read}
        month={month.month}
        seen={month.seen}
        may={mayDo(link, month)}
        company={link.company_name}
        places={places}
        first={first}
        own={month.own_pence}
        accounts={accounts}
        closed={(link.months ?? [])
          .filter((m) => m.state === "locked" && m.month !== month.month && differsSince(m))
          .map((m) => ({
            month: m.month,
            href: checkHref(ws.organisation.slug, link.link, m.month),
            difference: closedDifference({
              parts: m.parts.filter((p) => p.state === "locked"),
            }),
          }))}
        running={month.month >= monthOf(londonToday())}
        minPeople={setup.settings.min_pay_group}
      />
    </>
  );
}
