import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/form-controls";
import { toggleControlLink } from "../actions";
import { toggleConditionLink } from "../licence-actions";
import type { ControlLink, ControlOption } from "../controls";
import { CONTROL_KINDS, type ControlKind } from "../schemas";

/**
 * The checks an obligation points at (the business's own checklists, audits, SOPs, HACCP plans,
 * assets, certificates or refusals log), with a form to link another and a button to unlink.
 */
export async function ControlPicker({
  orgSlug,
  target,
  links,
  options,
  canEdit,
}: {
  orgSlug: string;
  /** An obligation (regulatory.assess) or a licence condition (regulatory.licences). */
  target: { obligationId: string } | { conditionId: string };
  links: Pick<ControlLink, "kind" | "refId">[];
  options: Record<ControlKind, ControlOption[]>;
  canEdit: boolean;
}) {
  const t = await getTranslations("regulatory");
  const [field, targetId] =
    "obligationId" in target
      ? (["obligationId", target.obligationId] as const)
      : (["conditionId", target.conditionId] as const);
  const action = field === "obligationId" ? toggleControlLink : toggleConditionLink;
  const label = (l: Pick<ControlLink, "kind" | "refId">) =>
    options[l.kind].find((o) => o.id === l.refId)?.label ?? t("controls.unavailable");
  const choices = CONTROL_KINDS.flatMap((k) =>
    options[k]
      .filter((o) => !links.some((l) => l.kind === k && l.refId === o.id))
      .map((o) => ({ value: `${k}:${o.id}`, kind: k, label: o.label })),
  );
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-semibold">{t("controls.title")}</p>
      {links.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t("controls.none")}</p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {links.map((l) => (
            <li key={`${l.kind}:${l.refId}`} className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground text-xs">{t(`controls.kinds.${l.kind}`)}</span>
              <span>{label(l)}</span>
              {canEdit ? (
                <ActionForm action={action} className="gap-0" hideSuccess>
                  <input type="hidden" name="orgSlug" value={orgSlug} />
                  <input type="hidden" name={field} value={targetId} />
                  <input type="hidden" name="kind" value={l.kind} />
                  <input type="hidden" name="refId" value={l.refId} />
                  <input type="hidden" name="on" value="0" />
                  <Button type="submit" variant="ghost" size="sm" className="min-h-11">
                    {t("controls.unlink")}
                    <span className="sr-only"> {label(l)}</span>
                  </Button>
                </ActionForm>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canEdit && choices.length > 0 ? (
        <ActionForm action={action} className="gap-2">
          <input type="hidden" name="orgSlug" value={orgSlug} />
          <input type="hidden" name={field} value={targetId} />
          <input type="hidden" name="on" value="1" />
          <Field id={`reg-link-${targetId}`} label={t("controls.add")}>
            <Select name="choice" required defaultValue="">
              <option value="" disabled>
                {t("controls.choose")}
              </option>
              {CONTROL_KINDS.map((k) =>
                choices.some((c) => c.kind === k) ? (
                  <optgroup key={k} label={t(`controls.kinds.${k}`)}>
                    {choices
                      .filter((c) => c.kind === k)
                      .map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                  </optgroup>
                ) : null,
              )}
            </Select>
          </Field>
          <SubmitButton size="sm" className="self-start">
            {t("controls.link")}
          </SubmitButton>
        </ActionForm>
      ) : null}
    </div>
  );
}
