import { getTranslations } from "next-intl/server";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import type { Workspace } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { pounds } from "@/modules/finance/dash-words";
import { toPay } from "@/modules/finance/payments";
import { loadAhead } from "./data";

/** What is booked and due in the days ahead at one property. A part that the person can't open is left out. */
export async function Ahead({
  ws,
  place,
  today,
  elsewhere,
  recorded,
}: {
  ws: Workspace;
  place: string;
  today: string;
  /** The name of the property when another one is chosen at the top of the page. */
  elsewhere: string | null;
  /** The business records which bills are paid. */
  recorded: boolean;
}) {
  const t = await getTranslations("finance.dash.ahead");
  const a = await loadAhead(ws, place, today);
  const base = `/app/${ws.organisation.slug}`;
  const failed = t("failed");
  const known = (a.booked.data ?? []).flatMap((d) => d.occupancy_pct ?? []);
  const typed = (a.covers.data ?? []).filter((c) => c.covers !== null);
  const rows = [
    ...(a.booked.error === "failed" || known.length
      ? [
          {
            key: "rooms",
            title: t("rooms"),
            meta: t(a.practice ? "practice" : "roomsMeta"),
            value: known.length
              ? `${Math.round(known.reduce((n, x) => n + Number(x), 0) / known.length)}%`
              : failed,
          },
        ]
      : []),
    ...(a.covers.error === "failed" || typed.length
      ? [
          {
            key: "covers",
            title: t("covers"),
            meta: typed.length ? t("coversMeta", { count: typed.length }) : undefined,
            value: typed.length
              ? typed.reduce((n, c) => n + c.covers!, 0).toLocaleString("en-GB")
              : failed,
          },
        ]
      : []),
    ...(a.confirmed.error === "hidden"
      ? []
      : [
          {
            key: "events",
            href: elsewhere ? undefined : `${base}/events`,
            title: t("events"),
            meta: a.confirmed.data?.[0]
              ? t("eventsNext", {
                  title: a.confirmed.data[0].title,
                  day: formatDate(a.confirmed.data[0].day),
                })
              : undefined,
            value: a.confirmed.data ? String(a.confirmed.data.length) : failed,
          },
        ]),
    ...(a.bills.error === "hidden"
      ? []
      : [
          {
            key: "bills",
            href: `${base}/finance/costs?${recorded ? "tab=owed&" : ""}property=${place}`,
            title: t("bills"),
            meta: a.bills.data?.length
              ? t(recorded ? "billsLeft" : "billsMeta", { count: a.bills.data.length })
              : undefined,
            value: a.bills.data ? pounds(a.bills.data.reduce((n, b) => n + toPay(b), 0)) : failed,
          },
        ]),
  ];
  const head = {
    title: t("title", { days: a.days }),
    count: t("period", { from: formatDate(a.from).slice(0, 5), to: formatDate(a.to).slice(0, 5) }),
    tone: "mauve" as const,
  };
  return rows.length ? (
    <ListRows {...head}>
      {rows.map(({ key, value, ...r }) => (
        <ListRow key={key} {...r} trailing={value} fullTitle phoneFit />
      ))}
    </ListRows>
  ) : (
    <TintBox heading="h2" {...head}>
      <BoxBody>
        <p>{t("none")}</p>
      </BoxBody>
    </TintBox>
  );
}
