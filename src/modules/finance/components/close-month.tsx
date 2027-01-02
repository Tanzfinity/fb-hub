import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { ActionRow, BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { can, type Workspace } from "@/core/tenancy";
import { addDays, formatDate, formatDateTime } from "@/core/time";
import { loadCloseLeft } from "../close-load";
import { loadMissingDays, type FinanceRows } from "../data";
import { loadLeftOut, loadWaiting } from "../link-figure-load";
import { missingByProperty } from "../missing";
import { addMonths, formatMonth } from "../months";
import { changedSinceUsed } from "../needs-you";
import { WHOLE_BUSINESS } from "../schemas";
import type { FinanceSetup } from "../setup";
import {
  ClosedDaysForm,
  CloseMonthForm,
  OpenDayForm,
  ReleaseWagesForm,
  ReopenMonthForm,
} from "./close-forms";

const DAYS_NAMED = 5;
const ENDS = {
  none: null,
  shown: "reopenEnds",
  partly: "reopenEndsPartly",
  hidden: "reopenHidden",
  ended: null,
} as const;

/** The status of a month for the business itself and each property, with closing, reopening and closed days. */
export async function CloseMonth({
  ws,
  setup,
  data,
  month,
  now,
}: {
  ws: Workspace;
  setup: FinanceSetup;
  data: FinanceRows;
  month: string;
  now: string;
}) {
  const t = await getTranslations("finance.pl.close");
  const tw = await getTranslations("finance.pl");
  const tf = await getTranslations("finance");
  const bills = can(ws, "finance.bills");
  const manage = can(ws, "finance.manage");
  const ended = month < now;
  const names = new Map([...setup.locations, ...setup.closed_locations].map((l) => [l.id, l.name]));
  const order = [null, ...names.keys()];
  const places = [...data.months].sort((a, b) => order.indexOf(a.place) - order.indexOf(b.place));
  const gaps = missingByProperty(
    data.rows.map((r) => ({
      location_id: r.locationId,
      area: r.area,
      line: r.line,
      status: r.status,
      source: r.source,
    })),
  );
  const days = new Map(
    await Promise.all(
      places
        .filter((p) => p.place && p.status !== "locked")
        .map(
          async (p) =>
            [p.place, (await loadMissingDays(ws, p.place!, month)).map((d) => d.day)] as const,
        ),
    ),
  );
  // Only properties that use daily close are in it.
  const left = new Map((await loadCloseLeft(ws, month))?.map((l) => [l.id, l]));
  // not to know is no reason to leave the closing out
  const since = changedSinceUsed(await loadWaiting(ws).catch(() => null), month);
  const onlyThere = (await loadLeftOut(ws, { from: month, to: month }))?.map((l) => l.location_id);
  const named = (days: string[]) => {
    const words = days.slice(0, DAYS_NAMED).map(formatDate).join(", ");
    return days.length > DAYS_NAMED
      ? t("daysMore", { days: words, count: days.length - DAYS_NAMED })
      : words;
  };
  /** It can be closed without them, and then it goes on saying that nothing is entered. */
  const unentered = (place: string | null) => [
    ...new Set(
      data.rows
        .filter((r) => r.status === "not_entered" && r.locationId === place)
        .map((r) => r.line),
    ),
  ];
  const last = addDays(addMonths(month, 1), -1);
  const finance = `/app/${ws.organisation.slug}/finance`;

  return (
    <TintBox
      id="close-month"
      heading="h2"
      tone="cream"
      title={t("title")}
      description={t("description")}
    >
      <OpenRows>
        {places.map((p) => {
          const name = p.place === null ? tf("wholeBusiness") : (names.get(p.place) ?? "");
          const at = {
            orgSlug: ws.organisation.slug,
            place: p.place ?? WHOLE_BUSINESS,
            month,
          };
          const word = t(`status.${p.status}`);
          if (p.status === "locked") {
            const meta = [
              p.at && t("closedOn", { when: formatDateTime(p.at) }),
              p.days > 0 && t("withDays", { count: p.days }),
              (left.get(p.place ?? "")?.confirmed ?? 0) > 0 &&
                t("withOpenDays", { count: left.get(p.place!)!.confirmed }),
              p.changed && t("changed"),
              setup.sees_pay && p.totals === "none" && t("notReleased"),
              setup.sees_pay && p.totals === "partly" && t("partly"),
              setup.sees_pay && p.totals === "hidden" && t("hidden"),
              p.totals === "ended" && t("ended"),
            ]
              .filter(Boolean)
              .join(" ");
            const release = bills && setup.sees_pay && p.totals === "none";
            // What was given out is changed by somebody who can see pay.
            const reopen = manage && bills && (p.totals === "none" || setup.sees_pay);
            return release || reopen ? (
              <OpenRow
                phoneFit
                key={at.place}
                title={name}
                meta={meta}
                word={word}
                closeLabel={t("hide")}
                openLabel={t(release ? "releaseLabel" : "openLabel")}
              >
                <div className="flex flex-col gap-6">
                  {release ? <ReleaseWagesForm {...at} /> : null}
                  {reopen ? <ReopenMonthForm {...at} ends={ENDS[p.totals]} /> : null}
                </div>
              </OpenRow>
            ) : (
              <ActionRow
                phoneFit
                key={at.place}
                title={name}
                meta={`${meta} ${t(manage && bills ? "noReopenPay" : "noReopen")}`}
                word={word}
              />
            );
          }
          const missing = gaps.get(p.place) ?? [];
          const free = [...(days.get(p.place) ?? [])].sort();
          const { open = [], changed = [] } = left.get(p.place ?? "") ?? {};
          // Wages that were given out are closed again by somebody who can see pay.
          const payFirst = p.totals === "ended" && !setup.sees_pay;
          const meta = [
            missing.length
              ? t("gaps", {
                  lines: missing
                    .map((m) =>
                      t("gapWord", {
                        line: tf(`lines.${m.line as "rent"}`),
                        word: tw(`words.${m.status}`),
                      }),
                    )
                    .join(", "),
                })
              : ended
                ? since.includes(p.place)
                  ? t("changedInXero")
                  : !onlyThere || onlyThere.includes(p.place)
                    ? t(onlyThere ? "onlyInXero" : "onlyInXeroUnknown")
                    : free.length + open.length + changed.length === 0 && t("ready")
                : t("notEnded"),
            unentered(p.place).length > 0 &&
              t("unentered", {
                lines: unentered(p.place)
                  .map((l) => tf(`lines.${l as "rent"}`))
                  .join(", "),
              }),
            free.length > 0 &&
              t("days", {
                count: free.length,
                days: named(free),
              }),
            changed.length > 0 && t("changedDays", { count: changed.length, days: named(changed) }),
            open.length > 0 && t("openDays", { count: open.length, days: named(open) }),
            payFirst ? t("endedPay") : p.totals === "ended" && t("ended"),
            !bills && t("noClose"),
          ]
            .filter(Boolean)
            .join(" ");
          const mayClose = ended && missing.length === 0 && changed.length === 0 && !payFirst;
          if (!bills || (p.place === null && !mayClose))
            return <ActionRow phoneFit key={at.place} title={name} meta={meta} word={word} />;
          return (
            <OpenRow
              phoneFit
              key={at.place}
              title={name}
              meta={meta}
              word={word}
              closeLabel={t("hide")}
              openLabel={mayClose ? t("closeLabel") : t("daysLabel")}
            >
              <div className="flex flex-col gap-6">
                {mayClose ? (
                  <CloseMonthForm
                    {...at}
                    askDays={free.length > 0}
                    askOpenDays={open.length > 0}
                    wages={
                      p.totals === "ended"
                        ? "wagesEnded"
                        : setup.sees_pay
                          ? "wagesWithPay"
                          : "wagesWithoutPay"
                    }
                  />
                ) : null}
                {free.length ? <ClosedDaysForm {...at} days={free} /> : null}
                {p.place ? <OpenDayForm {...at} first={month} last={last} /> : null}
              </div>
            </OpenRow>
          );
        })}
      </OpenRows>
      {gaps.size ? (
        <BoxBody className="py-2">
          <Link
            href={`${finance}?month=${month.slice(0, 7)}`}
            className="text-accent-text inline-flex min-h-11 items-center self-start font-semibold underline underline-offset-4"
          >
            {tw("seeGaps")}: {formatMonth(month)}
          </Link>
        </BoxBody>
      ) : null}
    </TintBox>
  );
}
