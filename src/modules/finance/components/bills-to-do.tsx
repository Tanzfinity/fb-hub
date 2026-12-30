import "server-only";
import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { ActionRow, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { ShowMoreRows } from "@/components/ui/show-more";
import { formatPence } from "@/core/money";
import { formatDate, formatDateTime } from "@/core/time";
import type { CreditToChase, OpenDelivery, WaitingPhoto } from "../bill-load";
import type { Headline } from "./dash/headline";
import { PutAsideForm, TakeBackForm } from "./photo-list";

const LINK =
  "text-accent-text inline-flex min-h-11 items-center font-bold underline-offset-4 hover:underline";

/** What staff sent and nobody typed in yet, the oldest first. Those that were put aside stand below, to take back. */
export async function PhotosToTypeIn({
  photos,
  orgSlug,
  name,
  href,
}: {
  photos: WaitingPhoto[];
  orgSlug: string;
  /** The property's name; null when there is only one. */
  name: ((id: string | null) => string) | null;
  href: (id: string) => string;
}) {
  const t = await getTranslations("finance.bills.photos");
  const waiting = photos.filter((p) => p.status === "waiting");
  const aside = photos.filter((p) => p.status !== "waiting");
  const who = (p: WaitingPhoto) => p.supplier ?? t("noSupplier");
  const sent = (p: WaitingPhoto) =>
    [
      t(p.sent_by ? "sentBy" : "sent", {
        name: p.sent_by ?? "",
        when: formatDateTime(p.sent_at),
      }),
      name?.(p.location_id),
    ]
      .filter(Boolean)
      .join(", ");
  return (
    <TintBox heading="h2" tone="cream" title={t("title")} count={waiting.length}>
      <OpenRows>
        {waiting.map((p) => (
          <ActionRow key={p.id} title={who(p)} meta={sent(p)}>
            <Link
              href={href(p.id)}
              className={LINK}
              aria-label={t("typeInOf", { supplier: who(p), when: formatDateTime(p.sent_at) })}
            >
              {t("typeIn")}
            </Link>
          </ActionRow>
        ))}
        {waiting.length ? (
          <OpenRow phoneFit title={t("notABill")} meta={t("notABillHint")}>
            <ul className="flex flex-col gap-6">
              {waiting.map((p) => (
                <li key={p.id} className="flex flex-col gap-3">
                  <p className="font-semibold">
                    {who(p)}. {sent(p)}
                  </p>
                  <PutAsideForm orgSlug={orgSlug} photo={p.id} />
                </li>
              ))}
            </ul>
          </OpenRow>
        ) : null}
        {aside.map((p) => (
          <OpenRow key={p.id} phoneFit title={who(p)} meta={sent(p)} word={t("isAside")}>
            <div className="flex flex-col gap-3">
              <p>{p.reason}</p>
              <TakeBackForm orgSlug={orgSlug} photo={p.id} />
            </div>
          </OpenRow>
        ))}
      </OpenRows>
    </TintBox>
  );
}

/** What waits for somebody, for the top of the page. Nothing that is nought. */
export async function toDoFigures({
  photos,
  credits,
  deliveries,
}: {
  photos: WaitingPhoto[];
  credits: CreditToChase[];
  deliveries: OpenDelivery[];
}): Promise<Headline[]> {
  const t = await getTranslations("finance.bills.todo");
  const waiting = photos.filter((p) => p.status === "waiting");
  const sum = (rows: { pence: number }[]) => formatPence(rows.reduce((a, r) => a + r.pence, 0));
  const figures: (Headline | false)[] = [
    waiting.length > 0 && {
      key: "photos",
      label: t("photos"),
      value: String(waiting.length),
      note: t("oldest", { day: formatDate(waiting[0].sent_at) }),
    },
    credits.length > 0 && {
      key: "credits",
      label: t("credits"),
      value: sum(credits),
      note: t("suppliers", { n: new Set(credits.map((c) => c.supplier)).size }),
    },
    deliveries.length > 0 && {
      key: "deliveries",
      label: t("noBill"),
      value: sum(deliveries),
      note: t("deliveries", { n: deliveries.length }),
    },
  ];
  return figures.filter((f) => f !== false);
}

/** Goods that came and that no bill is joined to: their cost is known already where Stock counts it. */
export async function NoBillYet({
  deliveries,
  name,
  href,
}: {
  deliveries: OpenDelivery[];
  name: ((id: string | null) => string) | null;
  /** To type in its bill; left out for somebody who may not. */
  href?: (id: string) => string;
}) {
  const t = await getTranslations("finance.bills.todo");
  const counted = deliveries.every((d) => d.counted);
  return (
    <TintBox heading="h2" tone="mauve" title={t("noBill")} count={deliveries.length}>
      {counted ? (
        <p className="text-muted-foreground border-border border-t px-5 py-3 text-sm">
          {t("counted")}
        </p>
      ) : null}
      <ShowMoreRows
        as="ul"
        aria-label={t("noBill")}
        step={5}
        className="divide-border border-border divide-y overflow-hidden rounded-b-[13px] border-t"
      >
        {deliveries.map((d) => (
          <li key={d.batch_id}>
            <ActionRow
              phoneFit
              title={d.supplier ?? t("noSupplier")}
              meta={[
                t(d.billed ? "deliveredPart" : "delivered", {
                  day: formatDate(d.at),
                  n: d.lines - d.billed,
                }),
                d.reference,
                name?.(d.location_id),
              ]
                .filter(Boolean)
                .join(", ")}
              word={
                <span className="flex flex-col items-end">
                  <span className="tabular-nums">{formatPence(d.pence)}</span>
                  {d.waits ? (
                    <span className="text-sm text-(--danger-text)">{t("waits")}</span>
                  ) : null}
                </span>
              }
            >
              {href ? (
                <Link
                  href={href(d.batch_id)}
                  className={LINK}
                  aria-label={t("addOf", {
                    supplier: d.supplier ?? t("noSupplier"),
                    day: formatDate(d.at),
                  })}
                >
                  {t("add")}
                </Link>
              ) : null}
            </ActionRow>
          </li>
        ))}
      </ShowMoreRows>
    </TintBox>
  );
}

/** Money that suppliers were asked to give back, the oldest first. */
export async function CreditsToChase({
  credits,
  name,
  bill,
  href,
}: {
  credits: CreditToChase[];
  name: ((id: string | null) => string) | null;
  /** The bill that it was asked on. */
  bill: (id: string) => string;
  /** To type in the credit note. */
  href?: (id: string) => string;
}) {
  const t = await getTranslations("finance.bills.todo");
  const tc = await getTranslations("finance.bills.check");
  const tu = await getTranslations("stock.units");
  return (
    <TintBox heading="h2" tone="peach" title={t("credits")} count={credits.length}>
      <ShowMoreRows
        as="ul"
        aria-label={t("credits")}
        step={5}
        className="divide-border border-border divide-y overflow-hidden rounded-b-[13px] border-t"
      >
        {credits.map((c) => (
          <li key={c.id}>
            <ActionRow
              phoneFit
              title={
                <Link href={bill(c.bill_id)} className="underline-offset-4 hover:underline">
                  {c.supplier}
                </Link>
              }
              meta={[
                tc(c.part === "short" ? "creditShort" : "creditPrice", {
                  item: c.item,
                  quantity: c.quantity,
                  unit: tu(c.unit as "kg"),
                }),
                t("asked", { day: formatDate(c.asked_on) }),
                name?.(c.location_id),
              ]
                .filter(Boolean)
                .join(", ")}
              word={<span className="tabular-nums">{formatPence(c.pence)}</span>}
            >
              {href ? (
                <Link
                  href={href(c.id)}
                  className={LINK}
                  aria-label={t("creditInOf", { supplier: c.supplier, item: c.item })}
                >
                  {t("creditIn")}
                </Link>
              ) : null}
            </ActionRow>
          </li>
        ))}
      </ShowMoreRows>
    </TintBox>
  );
}
