import "server-only";
import { getCurrentProperty, listMyProperties } from "@/core/properties";
import { can, type Workspace } from "@/core/tenancy";
import { loadPurchaseYear } from "./purchase-load";
import { WHOLE_BUSINESS } from "./schemas";

/** `?property=` and `?year=` of the pages of CAPEX. Not from the Finance set-up, which people who only ask or approve can't read. */
export async function capexView(ws: Workspace, sp: Record<string, string | string[] | undefined>) {
  const [mine, { current }] = await Promise.all([listMyProperties(ws), getCurrentProperty(ws)]);
  const asked =
    sp.property === undefined
      ? mine.length === 1
        ? mine[0].id
        : current?.id
      : mine.find((p) => p.id === sp.property)?.id;
  let place = asked ?? null;
  const day =
    typeof sp.year === "string" && /^20\d\d-(0[1-9]|1[0-2])-01$/.test(sp.year) ? sp.year : null;
  let year = await loadPurchaseYear(ws, place, day);
  // Somebody who works in one department of a property does not cover its purchases: nothing there is not "£0".
  const places = mine.filter((p) => year.locations.includes(p.id));
  if (place && !year.locations.includes(place)) {
    place = places.length === 1 ? places[0].id : null;
    year = await loadPurchaseYear(ws, place, day);
  }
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
