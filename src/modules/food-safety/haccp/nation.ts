/**
 * The UK nation a property is in, which decides the HACCP template's legal limits
 * (food hygiene law is devolved: Scotland has its own Schedule 4 with 82 °C reheating and no
 * fixed chill figure). Properties store no nation, so the person chooses one when starting a
 * plan; the postcode only suggests it.
 */
export const NATIONS = ["england", "wales", "northern_ireland", "scotland"] as const;
export type Nation = (typeof NATIONS)[number];

const SCOTLAND = new Set([
  "AB",
  "DD",
  "DG",
  "EH",
  "FK",
  "G",
  "HS",
  "IV",
  "KA",
  "KW",
  "KY",
  "ML",
  "PA",
  "PH",
  "TD",
  "ZE",
]);
const WALES = new Set(["CF", "LL", "NP", "SA"]);
/** Areas that straddle the Welsh border: no suggestion, the person chooses. */
const BORDER = new Set(["SY", "CH", "HR", "LD"]);
/** Districts that differ from their area (TD15 Berwick-upon-Tweed is in England). */
const DISTRICTS: Record<string, Nation | null> = { TD15: "england", TD12: null };

/** A suggested nation for a UK postcode, or null when it cannot be told from the postcode. */
export function suggestNation(postcode: string | null): Nation | null {
  const outward = (postcode ?? "").trim().toUpperCase().split(/\s+/)[0];
  const match = /^([A-Z]{1,2})(\d[A-Z\d]?)$/.exec(
    outward.length > 4 ? outward.slice(0, -3) : outward,
  );
  if (!match) return null;
  const [, area, district] = match;
  const key = `${area}${district}`;
  if (key in DISTRICTS) return DISTRICTS[key];
  if (area === "BT") return "northern_ireland";
  if (SCOTLAND.has(area)) return "scotland";
  if (BORDER.has(area)) return null;
  if (WALES.has(area)) return "wales";
  return "england";
}
