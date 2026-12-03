import { getTranslations } from "next-intl/server";
import type { AllergenKey } from "../constants";
import { describeAllergens, splitApproved, type ApprovedAllergen } from "../format";

/**
 * "Contains: … / May contain: …" for an approved dish version. Wording follows
 * docs/ALLERGEN_SOURCES.md §8: never "safe", "free from" or "allergen-free".
 */
export async function ApprovedSummary({
  allergens,
  compact = false,
}: {
  allergens: ApprovedAllergen[];
  compact?: boolean;
}) {
  const t = await getTranslations("allergens");
  const name = (k: AllergenKey) => t(`names.${k}`);
  const kind = (k: string) => t(`kinds.${k}`);
  const { contains, mayContain } = splitApproved(allergens);
  return (
    <dl className={compact ? "flex flex-col gap-1 text-sm" : "flex flex-col gap-2"}>
      <div className="flex flex-wrap gap-x-2">
        <dt className="font-semibold">{t("contains")}</dt>
        <dd>{contains.length ? describeAllergens(contains, name, kind) : t("noneRecorded")}</dd>
      </div>
      {mayContain.length ? (
        <div className="flex flex-wrap gap-x-2">
          <dt className="font-semibold">{t("mayContain")}</dt>
          <dd>{describeAllergens(mayContain, name, kind)}</dd>
        </div>
      ) : null}
    </dl>
  );
}
