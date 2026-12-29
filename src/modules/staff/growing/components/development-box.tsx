import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Badge } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { ActionRow, BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatDate, londonToday } from "@/core/time";
import { addStep, changeStep, saveWish } from "../actions";
import type { Growing, Step } from "../types";

/** What the person would like to be, the skills it asks for, and the steps both agreed. */
export async function DevelopmentBox({
  slug,
  person,
  growing: g,
}: {
  slug: string;
  person: string;
  growing: Growing;
}) {
  const t = await getTranslations("hr.growing");
  const tl = await getTranslations("staff.skills.levels");
  const d = g.development;
  if (!d) return null;
  const self = g.side === "self";
  const canWrite = g.side !== "hr";
  if (!canWrite && !d.wants && !d.steps.length) return null;
  const change = (s: Step, what: "agree" | "done" | "stopped", label: string) => (
    <ActionForm action={changeStep} key={what}>
      <input type="hidden" name="orgSlug" value={slug} />
      <input type="hidden" name="stepId" value={s.id} />
      <input type="hidden" name="what" value={what} />
      <SubmitButton size="sm" variant={what === "agree" ? "secondary" : "ghost"}>
        <span>
          {label}
          <span className="sr-only">, {s.title}</span>
        </span>
      </SubmitButton>
    </ActionForm>
  );
  return (
    <TintBox heading="h2" tone="cream" title={t("development")}>
      <BoxBody>
        <p>
          {t("wants")} <strong>{d.wants ?? t("notSaid")}</strong>
        </p>
        {d.skills.length ? (
          <table className="w-full text-left">
            <caption className="text-muted-foreground pb-1 text-left text-sm">
              {d.wants ? t("skillsFor", { position: d.wants }) : t("skillsNow")}
            </caption>
            <thead>
              <tr className="text-muted-foreground text-sm">
                <th scope="col" className="py-1 pr-3 font-semibold">
                  {t("skill")}
                </th>
                <th scope="col" className="py-1 pr-3 font-semibold">
                  {t("now")}
                </th>
                <th scope="col" className="py-1 font-semibold">
                  {t("aim")}
                </th>
              </tr>
            </thead>
            <tbody>
              {d.skills.map((s) => (
                <tr key={s.skill} className="border-border border-t align-top">
                  <th scope="row" className="py-2 pr-3 font-semibold break-words">
                    {s.skill}
                  </th>
                  <td className="py-2 pr-3">{tl(s.now ?? "none")}</td>
                  <td className="py-2">{tl(s.aim)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </BoxBody>
      <OpenRows>
        {d.steps.map((s) => (
          <ActionRow
            key={s.id}
            title={s.title}
            meta={[
              s.by_on ? t("by", { date: formatDate(s.by_on) }) : null,
              s.agreed_name
                ? t("agreedBy", { one: s.by_name, two: s.agreed_name })
                : t("suggestedBy", { name: s.by_name }),
            ]
              .filter(Boolean)
              .join(" · ")}
            word={
              <Badge tone={s.state === "done" ? "success" : "neutral"}>
                {t(`stepStates.${s.state}`)}
              </Badge>
            }
            phoneFit
          >
            {canWrite && s.state === "planned" ? (
              <div className="flex flex-wrap gap-2">
                {!s.agreed_name && s.from_person !== self ? change(s, "agree", t("agree")) : null}
                {change(s, "done", t("stepStates.done"))}
                {change(s, "stopped", t("stopStep"))}
              </div>
            ) : null}
          </ActionRow>
        ))}
        {canWrite ? (
          <OpenRow title={t("addStep")} openLabel={t("add")}>
            <ActionForm action={addStep}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="person" value={person} />
              <Field id="step-title" label={t("step")} hint={t("stepHint")}>
                <Input name="title" required minLength={3} maxLength={200} />
              </Field>
              <Field id="step-by" label={t("byLabel")} optionalLabel={t("optional")}>
                <Input type="date" name="by" min={londonToday()} />
              </Field>
              <SubmitButton className="self-start">{t("addStep")}</SubmitButton>
            </ActionForm>
          </OpenRow>
        ) : null}
        {self && d.positions.length ? (
          <OpenRow title={t("sayWish")} openLabel={t("change")}>
            <ActionForm action={saveWish}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="person" value={person} />
              <Field id="wish" label={t("wishLabel")}>
                <Select name="position" defaultValue={d.wants_id ?? ""}>
                  <option value="">{t("notSaid")}</option>
                  {d.positions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.next ? t("nextStep", { position: p.name }) : p.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <SubmitButton className="self-start">{t("save")}</SubmitButton>
            </ActionForm>
          </OpenRow>
        ) : null}
      </OpenRows>
    </TintBox>
  );
}
