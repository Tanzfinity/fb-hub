import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { can, type Workspace } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { Answer, type Headline } from "@/modules/finance/components/dash/headline";
import {
  FigureTable,
  type FigureCell,
  type FigureRow,
} from "@/modules/finance/components/figure-table";
import { againstWords, pounds } from "@/modules/finance/dash-words";
import { formatShare, type Say } from "@/modules/finance/pl-words";
import { formatPence } from "@/core/money";
import { loadWaiting, loadWeek, loadYesterday, type WeekLoaded } from "./data";
import type { WeekDay } from "./week";

type Props = {
  ws: Workspace;
  place: string;
  monday: string;
  today: string;
  /** The name of the property when another one is chosen at the top of the page: the other pages would open at that one. */
  elsewhere: string | null;
};

const DAY = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" });
const SHORT = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });
const at = (day: string) => new Date(`${day}T12:00:00Z`);
const dayName = (day: string) => `${SHORT.format(at(day))} ${formatDate(day).slice(0, 5)}`;
const hours = (minutes: number) => (Math.round(Math.abs(minutes) / 6) / 10).toLocaleString("en-GB");

/** Beside the budget of the rota: over is worse. */
const beside = (t: Say, pence: number) => ({
  words: againstWords(t, "wages", pence),
  tone:
    Math.abs(pence) < 50 ? ("quiet" as const) : pence > 0 ? ("bad" as const) : ("good" as const),
});

function answerOf(t: Say, ws: Workspace, w: WeekLoaded) {
  if (!ws.enabledModules.has("rota")) return { answer: t("dash.week.answer.notUsed") };
  if (!w.sees.cost)
    return {
      answer: t(
        `dash.week.answer.${w.costFailed ? "failed" : ws.enabledModules.has("hr_pay") ? "hidden" : "noPay"}`,
      ),
    };
  const { total, uncosted, over } = w.week;
  const state = w.state && t(`dash.week.state.${w.state}`);
  if (w.state === "empty") return { answer: t("dash.week.answer.empty") };
  const extra = [
    uncosted > 0 && t("dash.week.uncosted", { count: uncosted }),
    state && w.state !== "published" && `${state}.`,
  ];
  if (!w.hasBudget)
    return {
      answer: t("dash.week.answer.noBudget"),
      why: extra.filter(Boolean).join(" ") || undefined,
    };
  if (total.off === null)
    return {
      answer: t("dash.week.answer.unknown"),
      why: extra.filter(Boolean).join(" ") || undefined,
    };
  const how = Math.abs(total.off) < 50 ? "same" : total.off > 0 ? "over" : "under";
  const days = over
    .slice(0, 2)
    .map((d) => t("dash.week.dayOver", { day: DAY.format(at(d.day)), amount: pounds(d.off!) }));
  return {
    answer: t(`dash.week.answer.${how}`, { amount: pounds(Math.abs(total.off)) }),
    why:
      [
        how === "over" &&
          days.length > 0 &&
          t("dash.week.most", { days: new Intl.ListFormat("en-GB").format(days) }),
        ...extra,
      ]
        .filter(Boolean)
        .join(" ") || undefined,
  };
}

/** The answer of the week and its four figures. */
export async function WeekHead({ ws, place, monday, today, elsewhere }: Props) {
  const t = (await getTranslations("finance")) as unknown as Say;
  const [w, y] = await Promise.all([
    loadWeek(ws, place, monday, today),
    loadYesterday(ws, place, today),
  ]);
  const base = `/app/${ws.organisation.slug}`;
  const sold = y.sales.data;
  const { total, shareBp, budgetShareBp } = w.week;
  const worked = y.hours.data?.total.worked ?? 0;
  const sales: Headline = {
    key: "yesterday",
    label: t("dash.week.figure.yesterday"),
    value:
      sold?.total != null
        ? pounds(sold.total)
        : t(sold && !sold.byDay ? "dash.week.notByDay" : "dash.week.notIn"),
    against:
      sold?.total != null && sold.before !== null
        ? {
            words: againstWords(t, "sales", sold.total - sold.before),
            tone:
              Math.abs(sold.total - sold.before) < 50
                ? "quiet"
                : sold.total > sold.before
                  ? "good"
                  : "bad",
          }
        : undefined,
    note:
      sold?.total != null && sold.before !== null
        ? t("dash.week.lastWeek", { day: DAY.format(at(y.day)), amount: pounds(sold.before) })
        : undefined,
  };
  const figures: Headline[] = [
    sales,
    ...(y.hours.data
      ? [
          {
            key: "perHour",
            label: t("dash.week.figure.perHour"),
            value:
              sold?.total != null && worked > 0 && !y.hours.data.open
                ? formatPence(Math.round((sold.total * 60) / worked))
                : t("dash.week.notKnown"),
            note: t("dash.week.perHourNote"),
          },
        ]
      : []),
    ...(w.sees.cost
      ? [
          {
            key: "share",
            label: t("dash.week.figure.share"),
            value: shareBp === null ? t("dash.week.notKnown") : formatShare(shareBp),
            note:
              budgetShareBp === null
                ? undefined
                : t("dash.week.budget", { amount: formatShare(budgetShareBp) }),
          },
          {
            key: "cost",
            label: t("dash.week.figure.cost"),
            value: total.cost === null ? t("dash.week.notKnown") : pounds(total.cost),
            against: total.off === null ? undefined : beside(t, total.off),
            href: elsewhere ? undefined : `${base}/rota?week=${monday}`,
          },
        ]
      : []),
  ];
  return <Answer {...answerOf(t, ws, w)} figures={figures} />;
}

/** The first screen of whoever runs the days: the week ahead beside its budget, yesterday, and what waits. */
export async function WeekView(props: Props & { from: number }) {
  const { ws, place, monday, today, from, elsewhere } = props;
  const t = (await getTranslations("finance")) as unknown as Say;
  const [w, y, waiting] = await Promise.all([
    loadWeek(ws, place, monday, today),
    loadYesterday(ws, place, today),
    loadWaiting(ws, place, today),
  ]);
  const failed =
    w.failed || [y.sales, y.hours, ...Object.values(waiting)].some((x) => x.error === "failed");
  return (
    <div className="flex flex-col gap-5">
      {failed ? <Alert tone="warning">{t("dash.week.failed")}</Alert> : null}
      {elsewhere ? (
        <Alert tone="info">{t("dash.week.elsewhere", { name: elsewhere })}</Alert>
      ) : null}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,8fr)_minmax(0,5fr)] lg:items-start">
        <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-5">
          <Days {...{ t, ws, w, monday, elsewhere }} />
          <Hours {...{ t, y }} />
        </div>
        <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-5">
          <Waiting {...{ t, ws, w, waiting, monday, from, elsewhere }} />
          <Sales {...{ t, y }} />
          {waiting.waste.data &&
          (waiting.waste.data.records > 0 || waiting.waste.data.prevValuePence > 0) ? (
            <ListRows
              className="order-5 lg:order-none"
              title={t("dash.week.losses.title")}
              tone="mauve"
            >
              <ListRow
                href={elsewhere ? undefined : `/app/${ws.organisation.slug}/stock/waste`}
                title={t("dash.week.losses.value")}
                meta={t("dash.week.losses.meta", {
                  amount: pounds(waiting.waste.data.prevValuePence),
                })}
                trailing={pounds(waiting.waste.data.valuePence)}
                fullTitle
                phoneFit
              />
            </ListRows>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Days({
  t,
  ws,
  w,
  monday,
  elsewhere,
}: { t: Say; w: WeekLoaded } & Pick<Props, "ws" | "monday" | "elsewhere">) {
  const { sees, week, hasBudget } = w;
  const title = t("dash.week.title", { day: formatDate(monday) });
  if (!sees.rooms && !sees.covers && !sees.cost)
    return (
      <TintBox
        className="order-2 lg:order-none"
        heading="h2"
        tone="mauve"
        title={t("dash.week.none.title")}
      >
        <BoxBody>
          <p>{t("dash.week.none.body")}</p>
        </BoxBody>
      </TintBox>
    );
  const count = (n: number | null, of: "rooms" | "covers"): FigureCell => ({
    value: n === null ? "–" : n.toLocaleString("en-GB"),
    unit: n === null ? undefined : t(`dash.week.unit.${of}`),
  });
  const money = (n: number | null): FigureCell => ({ value: n === null ? "–" : pounds(n) });
  const off = (n: number | null): FigureCell => {
    if (n === null) return { value: "–", tone: "quiet" };
    const { words, tone } = beside(t, n);
    return { value: words, tone };
  };
  const cells = (d: Pick<WeekDay, "rooms" | "covers" | "sales" | "cost" | "off">) => [
    ...(sees.rooms ? [count(d.rooms, "rooms")] : []),
    ...(sees.covers ? [count(d.covers, "covers")] : []),
    ...(sees.sales ? [money(d.sales)] : []),
    ...(sees.cost ? [money(d.cost)] : []),
    ...(sees.cost && hasBudget ? [off(d.off)] : []),
  ];
  const rows: FigureRow[] = [
    ...week.days.map((d) => ({
      key: d.day,
      name: dayName(d.day),
      note: d.events.join(", ") || undefined,
      cells: cells(d),
    })),
    { key: "week", name: t("dash.week.week"), strong: true, cells: cells(week.total) },
  ];
  const blank = [...week.days, week.total].some(
    (d) =>
      (sees.rooms && d.rooms === null) ||
      (sees.covers && d.covers === null) ||
      (sees.sales && d.sales === null),
  );
  const notes = [
    sees.cost && hasBudget && "equal",
    sees.covers && "covers",
    sees.cost && "employer",
    blank && "blank",
    w.practice && "practice",
  ].filter((k): k is string => !!k);
  return (
    <TintBox
      className="order-2 lg:order-none"
      heading="h2"
      tone="mauve"
      title={title}
      count={w.state ? t(`dash.week.state.${w.state}`) : undefined}
    >
      <FigureTable
        more
        label={title}
        columns={[
          t("dash.week.day"),
          ...(sees.rooms ? [t("dash.week.rooms")] : []),
          ...(sees.covers ? [t("dash.week.covers")] : []),
          ...(sees.sales ? [t("dash.week.sales")] : []),
          ...(sees.cost ? [t("dash.week.cost")] : []),
          ...(sees.cost && hasBudget ? [t("dash.week.against")] : []),
        ]}
        rows={rows}
      />
      <p className="text-muted-foreground border-border border-t px-5 py-3 text-sm">
        {notes.map((k) => t(`dash.week.notes.${k}`)).join(" ")}
      </p>
      {!elsewhere && ws.enabledModules.has("rota") && can(ws, "rota.manage") ? (
        <p className="border-border border-t px-5 py-1">
          <Link
            href={`/app/${ws.organisation.slug}/rota?week=${monday}`}
            className="text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline"
          >
            {t("dash.week.open")}
          </Link>
        </p>
      ) : null}
    </TintBox>
  );
}

type Yesterday = Awaited<ReturnType<typeof loadYesterday>>;

function Hours({ t, y }: { t: Say; y: Yesterday }) {
  const h = y.hours.data;
  if (!h) return null;
  // As the hours are shown, so a row adds up.
  const tenths = (n: number) => Math.round(n / 6);
  const off = (r: { worked: number; planned: number }): FigureCell => {
    const n = (tenths(r.worked) - tenths(r.planned)) * 6;
    return n === 0
      ? { value: t("dash.week.yesterday.same"), tone: "quiet" }
      : {
          value: t(`dash.week.yesterday.${n > 0 ? "more" : "fewer"}`, { hours: hours(n) }),
          tone: Math.abs(n) < 60 ? "quiet" : n > 0 ? "bad" : "good",
        };
  };
  return (
    <TintBox
      className="order-4 lg:order-none"
      heading="h2"
      tone="cream"
      title={t("dash.week.yesterday.hours")}
      count={dayName(y.day)}
    >
      {h.rows.length ? (
        <FigureTable
          more={h.open > 0}
          label={t("dash.week.yesterday.hours")}
          columns={["department", "worked", "planned", "off"].map((k) =>
            t(`dash.week.yesterday.${k}`),
          )}
          rows={[
            ...h.rows.map((r) => ({
              key: r.id ?? "none",
              name: r.name ?? t("dash.week.yesterday.none"),
              cells: [{ value: hours(r.worked) }, { value: hours(r.planned) }, off(r)],
            })),
            {
              key: "total",
              name: t("dash.week.yesterday.total"),
              strong: true,
              cells: [
                { value: hours(h.total.worked) },
                { value: hours(h.total.planned) },
                off(h.total),
              ],
            },
          ]}
        />
      ) : (
        <BoxBody>
          <p>{t("dash.week.yesterday.empty")}</p>
        </BoxBody>
      )}
      {h.open ? (
        <p className="text-muted-foreground border-border border-t px-5 py-3 text-sm">
          {t("dash.week.yesterday.open", { count: h.open })}
        </p>
      ) : null}
    </TintBox>
  );
}

function Sales({ t, y }: { t: Say; y: Yesterday }) {
  const s = y.sales.data;
  if (!s) return null;
  if (s.total === null || !s.streams.length)
    return (
      <TintBox
        className="order-3 lg:order-none"
        heading="h2"
        tone="cream"
        title={t("dash.week.yesterday.sales")}
      >
        <BoxBody>
          <p>
            {s.total === null
              ? t(`dash.week.yesterday.${s.byDay ? "salesNone" : "notByDay"}`, {
                  day: formatDate(y.day),
                })
              : pounds(s.total)}
          </p>
        </BoxBody>
      </TintBox>
    );
  return (
    <ListRows
      className="order-3 lg:order-none"
      title={t("dash.week.yesterday.sales")}
      count={pounds(s.total)}
      tone="cream"
    >
      {s.streams.map((x) => (
        <ListRow
          key={x.line}
          title={t(`lines.${x.line}`)}
          trailing={pounds(x.pence)}
          fullTitle
          phoneFit
        />
      ))}
    </ListRows>
  );
}

function Waiting({
  t,
  ws,
  w,
  waiting,
  monday,
  from,
  elsewhere,
}: Pick<Props, "ws" | "monday" | "elsewhere"> & {
  t: Say;
  w: WeekLoaded;
  waiting: Awaited<ReturnType<typeof loadWaiting>>;
  /** Smaller differences are not listed. */
  from: number;
}) {
  const base = `/app/${ws.organisation.slug}`;
  const { off } = w.week.total;
  const rows = [
    ...(w.canChange && off !== null && off >= from
      ? [
          {
            key: "rota",
            href: `${base}/rota?week=${monday}`,
            title: t("dash.week.needs.rota"),
            meta: w.state ? t(`dash.week.state.${w.state}`) : undefined,
            word: t("dash.week.needs.over", { amount: pounds(off) }),
            tone: "danger" as const,
          },
        ]
      : []),
    ...(waiting.outOfUse.data
      ? [
          {
            key: "rooms",
            href: `${base}/housekeeping`,
            title: t("dash.week.needs.outOfUse"),
            meta: t("dash.week.needs.outOfUseMeta"),
            word: String(waiting.outOfUse.data),
            tone: "warning" as const,
          },
        ]
      : []),
    ...(waiting.overtime.data?.people
      ? [
          {
            key: "overtime",
            href: `${base}/staff/reports`,
            title: t("dash.week.needs.overtime"),
            meta: t("dash.week.needs.overtimeMeta", { count: waiting.overtime.data.people }),
            word: t("dash.week.needs.hours", { hours: hours(waiting.overtime.data.minutes) }),
            tone: "warning" as const,
          },
        ]
      : []),
    ...(waiting.timesheets.data
      ? [
          {
            key: "timesheets",
            href: `${base}/rota/timesheets`,
            title: t("dash.week.needs.timesheets"),
            meta: t("dash.week.needs.timesheetsMeta"),
            word: String(waiting.timesheets.data),
            tone: "warning" as const,
          },
        ]
      : []),
  ];
  if (!rows.length)
    return (
      <TintBox
        className="order-1 lg:order-none"
        heading="h2"
        tone="peach"
        title={t("dash.week.needs.title")}
      >
        <BoxBody>
          <p>{t("dash.week.needs.none")}</p>
        </BoxBody>
      </TintBox>
    );
  return (
    <ListRows
      className="order-1 lg:order-none"
      title={t("dash.week.needs.title")}
      count={rows.length}
      tone="peach"
    >
      {rows.map((r) => (
        <ListRow
          key={r.key}
          href={elsewhere ? undefined : r.href}
          title={r.title}
          meta={r.meta}
          status={{ label: r.word, tone: r.tone }}
          fullTitle
          phoneFit
        />
      ))}
    </ListRows>
  );
}
