import { getTranslations } from "next-intl/server";
import type { Workspace } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { Alert } from "@/components/ui/feedback";
import { salesTo } from "../../dash-words";
import { loadPicture } from "../../picture-load";
import type { Say } from "../../pl-words";
import type { FinanceSetup } from "../../setup";
import { storyOf } from "../../story";
import { Answer } from "./headline";
import { loadMoney, moneyFigures } from "./money-boxes";

/** The answer of a month and its four figures, for one property or for everything that the person covers. */
export async function MonthHead({
  ws,
  setup,
  place,
  month,
  now,
  base,
  business = false,
}: {
  ws: Workspace;
  setup: FinanceSetup;
  place: string | null;
  month: string;
  now: string;
  base: string;
  /** The owner's screen: cash and purchases take the place of the last two figures when they are known. */
  business?: boolean;
}) {
  const t = (await getTranslations("finance")) as unknown as Say;
  const [loaded, money] = await Promise.all([
    loadPicture(ws, setup, place, month, now),
    business && month === now ? loadMoney(ws, setup) : null,
  ]);
  if (!loaded) return <Alert tone="warning">{t("busy")}</Alert>;
  const query = `month=${month.slice(0, 7)}&property=${place ?? "all"}`;
  const story = storyOf(t, {
    picture: loaded.picture,
    month,
    // Those pages show one property or the whole business, never "the properties of this person".
    links:
      place === null && !setup.whole_business
        ? {}
        : { profit: `${base}/profit-and-loss?${query}`, key: `${base}/key-figures?${query}` },
  });
  const extra = money ? moneyFigures(t, money, base) : [];
  const to = loaded.soFar && salesTo(loaded.soFar);
  const sales =
    to &&
    [
      to.day < month
        ? t("dash.sales.notYet")
        : t(to.there < to.of ? "dash.sales.upToSome" : "dash.sales.upTo", {
            day: formatDate(to.day),
            there: to.there,
            of: to.of,
          }),
      to.missing > 0 && t("dash.sales.missing", { count: to.missing }),
    ]
      .filter(Boolean)
      .join(" ");
  return (
    <div className="flex flex-col gap-4">
      {sales ? <p className="text-muted-foreground -mt-2">{sales}</p> : null}
      <Answer
        {...story}
        figures={[...story.figures.slice(0, story.figures.length - extra.length), ...extra]}
      />
    </div>
  );
}
