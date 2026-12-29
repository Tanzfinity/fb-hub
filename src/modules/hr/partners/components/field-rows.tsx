import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { ActionRow, BoxBody } from "@/components/ui/open-row";
import type { Direction, HrKind } from "@/core/integrations/hr/shape";
import { formatDate } from "@/core/time";
import { allowField } from "../actions";
import type { Choice, HrPartners } from "../data";

/**
 * Which details go out and come in, for one connection or for files. Each one is allowed on its own;
 * what is always needed is agreed to together. Nothing is on until somebody says so.
 */
export async function FieldRows({
  slug,
  kind,
  connectionId,
  choices,
  data,
  canEdit,
}: {
  slug: string;
  kind: HrKind;
  /** None: for files. */
  connectionId?: string;
  choices: readonly Choice[];
  data: HrPartners;
  canEdit: boolean;
}) {
  const t = await getTranslations("hr.partners");
  const shape = data.fields.filter((f) => f.kind === kind);
  const fieldOf = (c: Choice) => shape.find((f) => f.dir === c.dir && f.key === c.key);
  const open = choices.filter((c) => !c.on && fieldOf(c)?.class === "needed");
  const hidden = (
    <>
      <input type="hidden" name="orgSlug" value={slug} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="connectionId" value={connectionId ?? ""} />
    </>
  );
  const rows = (dir: Direction) => (
    <section>
      <h3 className="border-border bg-surface-muted border-t px-5 py-2.5 font-semibold">
        {t(dir === "out" ? "goesOut" : "comesIn")}
      </h3>
      <div className="divide-border border-border divide-y border-t">
        {choices
          .filter((c) => c.dir === dir)
          .map((c) => {
            const f = fieldOf(c);
            if (!f) return null;
            const label = t(`fields.${c.key}` as "fields.name");
            const said = c.at
              ? t(c.on ? "allowedBy" : "stoppedBy", {
                  name: c.by || t("somebody"),
                  date: formatDate(c.at),
                })
              : "";
            const warn = f.class === "sensitive" && !c.on ? t("sensitiveHint") : "";
            // Stopping is open to everybody here; allowing needs the right to see the detail.
            const button = canEdit && f.class !== "needed" && (c.on || data.can[f.needs]);
            return (
              <ActionRow
                key={c.key}
                title={label}
                meta={[f.class === "sensitive" ? t("sensitive") : "", warn, said]
                  .filter(Boolean)
                  .join(" · ")}
                word={f.class === "needed" ? t(c.on ? "needed" : "notYet") : t(c.on ? "on" : "off")}
              >
                {button ? (
                  <ActionForm action={allowField}>
                    {hidden}
                    <input type="hidden" name="dir" value={dir} />
                    <input type="hidden" name="field" value={c.key} />
                    <input type="hidden" name="on" value={c.on ? "no" : "yes"} />
                    <SubmitButton size="md" variant="secondary">
                      <span>
                        {t(c.on ? "stop" : "allow")}
                        <span className="sr-only">, {label}</span>
                      </span>
                    </SubmitButton>
                  </ActionForm>
                ) : null}
              </ActionRow>
            );
          })}
      </div>
    </section>
  );
  return (
    <>
      {open.length ? (
        <BoxBody>
          <p>
            {t("agreeHint", {
              fields: [...new Set(open.map((c) => t(`fields.${c.key}` as "fields.name")))].join(
                ", ",
              ),
            })}
          </p>
          {canEdit ? (
            <ActionForm action={allowField}>
              {hidden}
              <input type="hidden" name="on" value="yes" />
              <SubmitButton className="self-start max-md:w-full">{t("agree")}</SubmitButton>
            </ActionForm>
          ) : null}
        </BoxBody>
      ) : null}
      {rows("out")}
      {rows("in")}
    </>
  );
}
