import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Select } from "@/components/ui/form-controls";
import { ActionRow } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatDate } from "@/core/time";
import { decideWaiting } from "../actions";
import type { Sources, Waiting } from "../data";

/** What came in and waits. Each one says what would change; nothing changes until somebody accepts it. */
export async function WaitingBox({
  slug,
  items,
  benefits,
}: {
  slug: string;
  items: Waiting[];
  benefits: Sources["benefits"];
}) {
  const t = await getTranslations("hr.partners");
  if (!items.length) return null;
  const org = <input type="hidden" name="orgSlug" value={slug} />;
  const says = (w: Waiting) => {
    const on = w.on ? formatDate(w.on) : "";
    if (w.what === "pay_slip") return t("came.pay_slip", { on });
    if (w.what === "applicant") return t("came.applicant", { job: w.job ?? "" });
    const word = t(`word.${w.word}` as "word.joined");
    return w.what === "advert" ? t("came.advert", { word, on }) : t(`came.${w.what}`, { word, on });
  };
  return (
    <TintBox
      heading="h2"
      tone="peach"
      title={t("waiting")}
      count={items.length}
      description={t("waitingHint")}
    >
      <div className="divide-border border-border divide-y border-t">
        {items.map((w) => {
          const title = w.what === "advert" ? (w.job ?? "") : (w.name ?? t("noName"));
          const choose = benefits.filter((b) => b.kind === w.what);
          return (
            <ActionRow
              key={w.id}
              phoneFit
              title={title}
              meta={[
                says(w),
                w.what === "pay_slip" && !w.practice ? t("tellThem") : "",
                [w.email, w.phone].filter(Boolean).join(", "),
                w.now
                  ? t("listSays", {
                      state: t(`listState.${w.now.state}` as "listState.joined"),
                      on: formatDate(w.now.on),
                    })
                  : "",
                t(w.practice ? "fromPractice" : w.file ? "fromFile" : "fromCompany", {
                  date: formatDate(w.at),
                }),
              ]
                .filter(Boolean)
                .join(" · ")}
              word={w.practice ? t("practice") : undefined}
            >
              <div className="flex flex-wrap items-end gap-2">
                <ActionForm action={decideWaiting} className="flex flex-wrap items-end gap-2">
                  {org}
                  <input type="hidden" name="id" value={w.id} />
                  <input type="hidden" name="answer" value="accept" />
                  {choose.length > 1 ? (
                    <Field id={`benefit-${w.id}`} label={t("whichBenefit")}>
                      <Select name="benefit" required defaultValue="">
                        <option value="">{t("choose")}</option>
                        {choose.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  ) : null}
                  <SubmitButton size="md">
                    <span>
                      {t("accept")}
                      <span className="sr-only">, {title}</span>
                    </span>
                  </SubmitButton>
                </ActionForm>
                <ActionForm action={decideWaiting}>
                  {org}
                  <input type="hidden" name="id" value={w.id} />
                  <input type="hidden" name="answer" value="refuse" />
                  <SubmitButton size="md" variant="secondary">
                    <span>
                      {t("turnDown")}
                      <span className="sr-only">, {title}</span>
                    </span>
                  </SubmitButton>
                </ActionForm>
              </div>
            </ActionRow>
          );
        })}
      </div>
    </TintBox>
  );
}
