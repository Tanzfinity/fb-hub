import { ALLERGEN_KEYS, isAllergenKey, type AllergenKey } from "./constants";

/** One allergen in an approved dish version (allergen_dish_versions.allergens). */
export type ApprovedAllergen = {
  key: AllergenKey;
  status: "contains" | "may_contain";
  kinds: string[];
  sources: string[];
};

/** One line of the dish in an approved version (allergen_dish_versions.components). */
export type ApprovedComponent = {
  label: string;
  contains: { key: AllergenKey; kinds: string[] }[];
  may_contain: { key: AllergenKey; kinds: string[] }[];
};

const order = (key: string) => (ALLERGEN_KEYS as readonly string[]).indexOf(key);

function asStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** Reads the stored JSON defensively: unknown keys and malformed rows are dropped. */
export function parseApprovedAllergens(value: unknown): ApprovedAllergen[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((row) => {
      const r = row as Record<string, unknown>;
      const key = typeof r?.key === "string" ? r.key : "";
      const status = r?.status;
      if (!isAllergenKey(key) || (status !== "contains" && status !== "may_contain")) return [];
      return [
        {
          key,
          status,
          kinds: asStrings(r.kinds),
          sources: asStrings(r.sources),
        } satisfies ApprovedAllergen,
      ];
    })
    .sort((a, b) => order(a.key) - order(b.key));
}

export function parseApprovedComponents(value: unknown): ApprovedComponent[] {
  if (!Array.isArray(value)) return [];
  const list = (v: unknown) =>
    (Array.isArray(v) ? v : []).flatMap((x) => {
      const r = x as Record<string, unknown>;
      const key = typeof r?.key === "string" ? r.key : "";
      return isAllergenKey(key) ? [{ key, kinds: asStrings(r.kinds) }] : [];
    });
  return value.flatMap((row) => {
    const r = row as Record<string, unknown>;
    if (typeof r?.label !== "string") return [];
    return [{ label: r.label, contains: list(r.contains), may_contain: list(r.may_contain) }];
  });
}

/**
 * "milk, cereals containing gluten (wheat, barley)": allergen names in FSA
 * order, with the named cereal or nut in brackets.
 */
export function describeAllergens(
  items: { key: AllergenKey; kinds: string[] }[],
  name: (key: AllergenKey) => string,
  kind: (kind: string) => string,
): string {
  return [...items]
    .sort((a, b) => order(a.key) - order(b.key))
    .map((i) => (i.kinds.length ? `${name(i.key)} (${i.kinds.map(kind).join(", ")})` : name(i.key)))
    .join(", ");
}

/** Splits approved allergens into "contains" and "may contain" lists. */
export function splitApproved(allergens: ApprovedAllergen[]) {
  return {
    contains: allergens.filter((a) => a.status === "contains"),
    mayContain: allergens.filter((a) => a.status === "may_contain"),
  };
}

/** The 14-column matrix value for one allergen of an approved dish. */
export function matrixCell(allergens: ApprovedAllergen[], key: AllergenKey) {
  return allergens.find((a) => a.key === key) ?? null;
}

/** Reads the 14 allergen rows posted by the ingredient form. */
export function readIngredientForm(fd: FormData) {
  return ALLERGEN_KEYS.map((key) => ({
    key,
    status: String(fd.get(`status_${key}`) ?? "not_checked"),
    kinds: fd.getAll(`kinds_${key}`).filter((v): v is string => typeof v === "string"),
    note: String(fd.get(`note_${key}`) ?? "").trim(),
  }));
}

/**
 * The 14 answers as the page showed them, for `p_seen` of allergen_save_ingredient(): the save is
 * refused when a colleague changed one since. Compared as data in the database, so order is free.
 */
export function seenAllergens(
  rows: readonly {
    allergen_key: string;
    status: string;
    kinds: readonly string[];
    note: string | null;
  }[],
): string {
  return JSON.stringify(
    Object.fromEntries(rows.map((r) => [r.allergen_key, [r.status, r.kinds, r.note]])),
  );
}

/** Every cross-contact note as the page showed it, for allergen_write_cross_contact(). */
export function seenCrossContact(
  rows: readonly { allergen_key: string; kinds: readonly string[]; note: string }[],
): string {
  return JSON.stringify(Object.fromEntries(rows.map((r) => [r.allergen_key, [r.kinds, r.note]])));
}

/** Case- and accent-insensitive match on a dish name or category. */
export function matchesSearch(query: string, ...fields: (string | null | undefined)[]) {
  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const q = norm(query.trim());
  if (!q) return true;
  return fields.some((f) => f && norm(f).includes(q));
}

/**
 * The allergen summary a person is looking at, in the same form as
 * public.allergen_fingerprint(): "key:status:kind,kind" per allergen, joined
 * with ";", in the order allergen_suggestion() returns them. Sent with an
 * approval so the database can refuse it if the dish changed meanwhile.
 */
export function allergenFingerprint(
  rows: readonly { allergen_key: string; status: string; kinds: readonly string[] | null }[],
): string {
  return rows.map((r) => `${r.allergen_key}:${r.status}:${(r.kinds ?? []).join(",")}`).join(";");
}
