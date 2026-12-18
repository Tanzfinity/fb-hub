import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { formatDate } from "@/core/time";
import type { AllergenKey } from "../constants";
import type { CheckDish, CheckHit, CheckResult } from "../check";

/**
 * The four groups of an Allergy check (contains, may contain, not confirmed, nothing recorded).
 * Shared by the Allergy check page and the event sheet's dietary check, so the wording is the
 * same everywhere: never "safe" or "free from" (docs/ALLERGEN_SOURCES.md §8).
 */
export async function CheckResults({
  result,
  ticked,
  level = "h2",
  forLine = false,
}: {
  /** On an event sheet: the allergens come from a dietary line, not from ticks. */
  forLine?: boolean;
  result: CheckResult;
  /** The ticked allergens as words ("gluten or milk"). */
  ticked: string;
  level?: "h2" | "h3" | "h4";
}) {
  const t = await getTranslations("allergens");
  const name = (k: AllergenKey) => t(`names.${k}`);
  const kind = (k: string) => t(`kinds.${k}`);
  const hitLine = (h: CheckHit) => {
    const label = h.kinds.length ? `${name(h.key)} (${h.kinds.map(kind).join(", ")})` : name(h.key);
    return h.status === "contains"
      ? t("allergyCheck.contains", { allergen: label })
      : t("allergyCheck.mayContain", { allergen: label });
  };
  const approvedLine = (d: CheckDish) =>
    d.approved
      ? t("allergyCheck.approvedBy", {
          name: d.approved.approvedByName,
          date: formatDate(d.approved.approvedAt),
          number: d.approved.versionNo,
        })
      : null;
  return (
    <>
      <GroupBox
        level={level}
        title={t("allergyCheck.containsTitle")}
        hint={t(forLine ? "eventCheck.containsHint" : "allergyCheck.containsHint")}
        tone="danger"
        count={result.contains.length}
      >
        {result.contains.map(({ dish, hits }) => (
          <DishRow key={dish.id} dish={dish} meta={approvedLine(dish)}>
            <HitList hits={hits} line={hitLine} t={t} />
          </DishRow>
        ))}
      </GroupBox>

      <GroupBox
        level={level}
        title={t("allergyCheck.mayTitle")}
        hint={t(forLine ? "eventCheck.mayHint" : "allergyCheck.mayHint")}
        tone="warning"
        count={result.mayContain.length}
      >
        {result.mayContain.map(({ dish, hits }) => (
          <DishRow key={dish.id} dish={dish} meta={approvedLine(dish)}>
            <HitList hits={hits} line={hitLine} t={t} />
          </DishRow>
        ))}
      </GroupBox>

      <GroupBox
        level={level}
        title={t("allergyCheck.notConfirmedTitle")}
        hint={t("allergyCheck.notConfirmedHint")}
        tone="neutral"
        count={result.notConfirmed.length}
      >
        {result.notConfirmed.map((dish) => (
          <DishRow key={dish.id} dish={dish} meta={null}>
            <Badge tone="warning" className="self-start">
              {dish.approved ? t("allergyCheck.underReview") : t("allergyCheck.notApproved")}
            </Badge>
          </DishRow>
        ))}
      </GroupBox>

      <GroupBox
        level={level}
        title={t("allergyCheck.noneTitle")}
        hint={t(forLine ? "eventCheck.noneHint" : "allergyCheck.noneHint")}
        tone="neutral"
        count={result.noneRecorded.length}
      >
        {result.noneRecorded.map((dish) => (
          <DishRow key={dish.id} dish={dish} meta={null}>
            <p className="text-muted-foreground text-sm">
              {t("allergyCheck.noneLine", {
                allergens: ticked,
                name: dish.approved!.approvedByName,
                date: formatDate(dish.approved!.approvedAt),
              })}
            </p>
          </DishRow>
        ))}
      </GroupBox>
    </>
  );
}

function GroupBox({
  title,
  hint,
  tone,
  count,
  level,
  children,
}: {
  level: "h2" | "h3" | "h4";
  title: string;
  hint: string;
  tone: "danger" | "warning" | "neutral";
  count: number;
  children: React.ReactNode;
}) {
  if (!count) return null;
  const Heading = level;
  return (
    <section className="flex flex-col gap-2">
      <Heading className="flex items-center gap-2 text-base font-semibold">
        {title}
        <Badge tone={tone}>{count}</Badge>
      </Heading>
      <p className="text-muted-foreground text-sm">{hint}</p>
      <Card>
        <ul className="divide-border divide-y">{children}</ul>
      </Card>
    </section>
  );
}

function DishRow({
  dish,
  meta,
  children,
}: {
  dish: CheckDish;
  meta: string | null;
  children: React.ReactNode;
}) {
  return (
    <li className="flex flex-col gap-1.5 px-4 py-3">
      <p className="font-semibold">
        {dish.name}
        {dish.category ? (
          <span className="text-muted-foreground text-sm font-normal"> · {dish.category}</span>
        ) : null}
      </p>
      {children}
      {meta ? <p className="text-muted-foreground text-xs">{meta}</p> : null}
    </li>
  );
}

function HitList({
  hits,
  line,
  t,
}: {
  hits: CheckHit[];
  line: (h: CheckHit) => string;
  t: Awaited<ReturnType<typeof getTranslations<"allergens">>>;
}) {
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {hits.map((h) => (
        <li key={h.key}>
          <span
            className={
              h.status === "contains" ? "text-danger font-semibold" : "text-warning font-semibold"
            }
          >
            {line(h)}
          </span>
          {h.parts.length ? (
            <span className="text-muted-foreground">
              {" "}
              · {t("allergyCheck.inParts", { parts: h.parts.join(", ") })}
            </span>
          ) : null}
          {h.sources.length ? (
            <span className="text-muted-foreground">
              {" "}
              · {t("allergyCheck.fromSources", { sources: h.sources.join(", ") })}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
