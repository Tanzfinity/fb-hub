import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/ui/feedback";
import { ListRow, ListRows } from "@/components/ui/list-row";

export type CheckToRead = {
  id: string;
  kind: string;
  label: string;
  required: boolean;
  min_value: number | null;
  max_value: number | null;
  unit: string | null;
  guidance: string | null;
};

/** A checklist's checks, to read only: for someone who may not change this checklist. */
export async function ChecksToRead({ checks }: { checks: CheckToRead[] }) {
  const t = await getTranslations("checklists");
  const between = (c: CheckToRead) =>
    c.min_value === null && c.max_value === null
      ? null
      : t("runner.range", {
          min: c.min_value ?? "–",
          max: c.max_value ?? "–",
          unit: c.unit ?? "",
        }).trim();
  return (
    <ListRows title={t("builder.checksTitle")} count={checks.length}>
      {checks.length === 0 ? (
        <EmptyState title={t("noChecks")} />
      ) : (
        checks.map((c) => (
          <ListRow
            key={c.id}
            title={c.label}
            fullTitle
            phoneFit
            meta={[
              t(`kinds.${c.kind as "check"}`),
              between(c),
              c.required ? null : t("runner.optional"),
              c.guidance,
            ]
              .filter(Boolean)
              .join(" · ")}
          />
        ))
      )}
    </ListRows>
  );
}
