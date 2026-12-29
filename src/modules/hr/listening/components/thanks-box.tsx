import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ClientIdField } from "@/components/forms/client-id-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Select, Textarea } from "@/components/ui/form-controls";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatDate } from "@/core/time";
import { changeThanks, sendThanks } from "../actions";
import type { Thanks } from "../shared";

/** Thank-yous for the person (drawing 5), their team's when set-up says so, and saying one. No totals. */
export async function ThanksBox({ slug, thanks }: { slug: string; thanks: Thanks }) {
  const t = await getTranslations("hr.listening.thanks");
  const change = (id: string, act: "hide" | "show" | "delete") => (
    <ActionForm action={changeThanks} key={act}>
      <input type="hidden" name="orgSlug" value={slug} />
      <input type="hidden" name="thanksId" value={id} />
      <input type="hidden" name="act" value={act} />
      <SubmitButton size="md" variant="secondary">
        {t(act)}
      </SubmitButton>
    </ActionForm>
  );
  return (
    <TintBox heading="h2" tone="peach" title={t("title")}>
      {thanks.mine.length ? null : <BoxBody className="text-muted-foreground">{t("none")}</BoxBody>}
      <OpenRows>
        {thanks.mine.map((x) => (
          <OpenRow
            key={x.id}
            title={t("from", { name: x.from })}
            meta={
              <>
                <span className="text-foreground block text-base">{x.words}</span>
                {formatDate(x.on)}
              </>
            }
          >
            <div className="flex flex-col gap-3">
              <p>{x.team ? (x.hidden ? t("hiddenNow") : t("teamSees")) : t("onlyYou")}</p>
              <div className="flex flex-wrap gap-3">
                {x.team ? change(x.id, x.hidden ? "show" : "hide") : null}
                {change(x.id, "delete")}
              </div>
            </div>
          </OpenRow>
        ))}
        {thanks.team.length ? (
          <OpenRow title={t("team")} flush>
            <ul className="divide-border divide-y">
              {thanks.team.map((x, i) => (
                <li key={i} className="py-3 pr-5">
                  <p className="font-semibold">{t("fromTo", { from: x.from, to: x.to })}</p>
                  <p className="break-words">{x.words}</p>
                  <p className="text-muted-foreground text-sm">{formatDate(x.on)}</p>
                </li>
              ))}
            </ul>
          </OpenRow>
        ) : null}
        {thanks.people.length ? (
          <OpenRow title={t("say")}>
            <ActionForm action={sendThanks} className="md:max-w-xl">
              <input type="hidden" name="orgSlug" value={slug} />
              <ClientIdField />
              <Field id="thanks-person" label={t("person")}>
                <Select name="person" required defaultValue="">
                  <option value="">{t("choose")}</option>
                  {thanks.people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                id="thanks-words"
                label={t("words")}
                hint={t(thanks.team_sees ? "readByTeam" : "readByPerson")}
              >
                <Textarea name="words" rows={3} required minLength={2} maxLength={300} />
              </Field>
              <SubmitButton size="md" className="self-start">
                {t("send")}
              </SubmitButton>
            </ActionForm>
          </OpenRow>
        ) : null}
      </OpenRows>
    </TintBox>
  );
}
