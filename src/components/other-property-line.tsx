import { getFormatter, getTranslations } from "next-intl/server";
import { SubmitButton } from "@/components/forms/submit-button";
import { propertiesWith, type PropertyRecords } from "@/core/other-property";
import { setCurrentProperty } from "@/core/property-actions";
import type { Workspace } from "@/core/tenancy";

/** At most this many buttons; the property picker in the header has them all. */
const BUTTONS = 3;

/**
 * For an empty page of a module that is kept per property: which property is showing, where the
 * records are, and a button that changes to it (the picker's own action, so it works without
 * JavaScript). Render it only when the page is empty: that is when it reads anything.
 */
export async function OtherPropertyLine({ ws, what }: { ws: Workspace; what: PropertyRecords }) {
  const found = await propertiesWith(ws, what);
  if (!found) return null;
  const [t, format] = await Promise.all([getTranslations("otherProperty"), getFormatter()]);
  return (
    <div data-other-property className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <p>
        {t("showing", { property: found.current.name })}{" "}
        {t(what, { properties: format.list(found.others.map((p) => p.name)) })}
      </p>
      {found.others.slice(0, BUTTONS).map((p) => (
        <form key={p.id} action={setCurrentProperty}>
          <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
          <input type="hidden" name="propertyId" value={p.id} />
          <SubmitButton size="md" variant="secondary">
            {t("change", { property: p.name })}
          </SubmitButton>
        </form>
      ))}
    </div>
  );
}
