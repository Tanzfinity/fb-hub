import "server-only";
import { getCurrentProperty, listMyProperties } from "@/core/properties";
import { can, type Workspace } from "@/core/tenancy";
import { loadPurchaseYear } from "./purchase-load";
import { WHOLE_BUSINESS } from "./schemas";

/** `?property=` and `?year=` of the pages of CAPEX. Not from the Finance set-up, which people who only ask or approve can't read. */
export async function capexView(ws: Workspace, sp: Record<string, string | string[] | undefined>) {
  const [places, { current }] = await Promise.all([listMyProperties(ws), getCurrentProperty(ws)]);
  const asked =
    sp.property === undefined
      ? places.length === 1
        ? places[0].id
        : current?.id
      : places.find((p) => p.id === sp.property)?.id;
  const place = asked ?? null;
  const day =
    typeof sp.year === "string" && /^20\d\d-(0[1-9]|1[0-2])-01$/.test(sp.year) ? sp.year : null;
  const year = await loadPurchaseYear(ws, place, day);
  const nameOf = (id: string | null) => places.find((p) => p.id === id)?.name ?? null;
  return { places, place, year, nameOf, mayAsk: can(ws, "finance.capex") };
}

/** Where something may be bought: the properties, and the business itself for somebody who covers all of it. */
export const buyingPlaces = (
  places: { id: string; name: string }[],
  whole: boolean,
  business: string,
) => [
  ...places.map((p) => ({ value: p.id, label: p.name })),
  ...(whole ? [{ value: WHOLE_BUSINESS, label: business }] : []),
];
