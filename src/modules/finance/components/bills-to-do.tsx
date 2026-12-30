import "server-only";
import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { ActionRow, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatDateTime } from "@/core/time";
import type { WaitingPhoto } from "../bill-load";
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
