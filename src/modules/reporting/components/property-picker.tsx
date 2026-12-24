import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/form-controls";
import type { ReportScope } from "@/modules/reporting/reports/context";

/** A GET form to choose one property or all of them; keeps the period. Hidden with one property. */
export async function PropertyPicker({
  action,
  scope,
  id,
}: {
  action: string;
  scope: ReportScope;
  id: string;
}) {
  if (scope.properties.length < 2) return null;
  const t = await getTranslations("reportScreens.common");
  return (
    <form method="get" action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="period" value={String(scope.period)} />
      {scope.period === "custom" ? (
        <>
          <input type="hidden" name="from" value={scope.from} />
          <input type="hidden" name="to" value={scope.to} />
        </>
      ) : null}
      <Label htmlFor={id} className="sr-only">
        {t("property")}
      </Label>
      <select
        id={id}
        name="location"
        defaultValue={scope.location}
        className="border-input bg-surface h-11 rounded-(--radius-button) border px-3 text-base"
      >
        <option value="all">{t("allProperties")}</option>
        {scope.properties.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <Button type="submit" size="sm" variant="secondary" className="h-11 sm:h-11">
        {t("show")}
      </Button>
    </form>
  );
}

/** Period and property as a query string, for links between the hub, reports and downloads. */
export function scopeQuery(scope: ReportScope, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams();
  q.set("period", String(scope.period));
  if (scope.period === "custom") {
    q.set("from", scope.from);
    q.set("to", scope.to);
  }
  if (scope.location) q.set("location", scope.location);
  for (const [k, v] of Object.entries(extra)) q.set(k, v);
  return q.toString();
}
