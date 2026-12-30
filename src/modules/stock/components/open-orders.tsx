import "server-only";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatDate } from "@/core/time";
import { formatQuantity } from "../constants";
import type { OpenOrder } from "../orders";
import { EndOrderForm } from "./order-form";

/** Orders with something still to come, and the way to book them in. */
export async function OpenOrders({
  orders,
  base,
  orgSlug,
  manager,
  today,
}: {
  orders: OpenOrder[];
  /** The stock pages. */
  base: string;
  orgSlug: string;
  manager: boolean;
  today: string;
}) {
  if (!orders.length) return null;
  const t = await getTranslations("stock");
  return (
    <TintBox
      heading="h2"
      id="on-order"
      tone="mauve"
      title={t("order.open.title")}
      count={orders.length}
      className="scroll-mt-24 print:hidden"
    >
      <OpenRows>
        {orders.map((o) => {
          const late = o.expected_on !== null && o.expected_on < today;
          return (
            <OpenRow
              key={o.id}
              phoneFit
              title={o.supplier}
              meta={[
                t("order.open.ordered", { day: formatDate(o.ordered_on) }),
                o.expected_on && t("order.open.expected", { day: formatDate(o.expected_on) }),
                o.started && t("order.open.part"),
              ]
                .filter(Boolean)
                .join(", ")}
              word={late ? t("order.open.late") : undefined}
            >
              <div className="flex flex-col gap-4">
                <ul className="flex flex-col gap-1">
                  {o.lines.map((l) => {
                    const unit = t(`units.${l.unit}`);
                    return (
                      <li key={l.item_id}>
                        {l.name}: {formatQuantity(l.quantity)} {unit}
                        {l.arrived > 0
                          ? `, ${t("order.open.arrived", { quantity: `${formatQuantity(l.arrived)} ${unit}` })}`
                          : ""}
                      </li>
                    );
                  })}
                </ul>
                <Button asChild className="self-start">
                  <Link href={`${base}/deliveries?new=delivery&order=${o.id}#new-delivery`}>
                    {t("order.open.book")}
                  </Link>
                </Button>
                {manager ? (
                  <EndOrderForm orgSlug={orgSlug} order={o.id} started={o.started} />
                ) : null}
              </div>
            </OpenRow>
          );
        })}
      </OpenRows>
    </TintBox>
  );
}
