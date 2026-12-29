"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { decideVacancy, saveVacancy, switchVacancy } from "../actions";
import { touchesProtected, type HiringPlace, type Named, type Vacancy } from "../shared";

const pounds = (pence: number | null) => (pence === null ? "" : (pence / 100).toFixed(2));

/** The plain warning beside words a business writes itself. It never stops anybody. */
export function ProtectedNote({ text }: { text: string }) {
  const t = useTranslations("hr.hiring.protected");
  return (
    <>
      <p className="text-muted-foreground text-sm">{t("line")}</p>
      {touchesProtected(text) ? <Alert tone="warning">{t("noticed")}</Alert> : null}
    </>
  );
}

export function VacancyForm({
  orgSlug,
  jobs,
  places,
  people,
  approval,
  vacancy: v,
}: {
  orgSlug: string;
  jobs: Named[];
  places: HiringPlace[];
  people: Named[];
  approval: boolean;
  vacancy?: Vacancy;
}) {
  const t = useTranslations("hr.hiring.vacancies");
  const [why, setWhy] = useState<string>(v?.why ?? "new");
  const [look, setLook] = useState(v?.score_questions.join("\n") ?? "");
  const id = `vacancy-${v?.id ?? "new"}`;
  const at = v ? (v.department_id ? `${v.location_id}/${v.department_id}` : v.location_id) : "";
  const listed = jobs.some((j) => j.id === v?.position_id);
  return (
    <ActionForm action={saveVacancy} errorInView className="md:max-w-3xl">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="id" value={v?.id ?? ""} />
      <input type="hidden" name="seen" value={v?.version ?? ""} />
      <div className="grid gap-4 md:grid-cols-2">
        <Field id={`${id}-job`} label={t("job")}>
          <Select name="position" required defaultValue={v?.position_id ?? ""}>
            <option value="">{t("chooseJob")}</option>
            {v && !listed ? <option value={v.position_id}>{v.job}</option> : null}
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${id}-place`} label={t("place")}>
          <Select name="place" required defaultValue={at}>
            <option value="">{t("choosePlace")}</option>
            {places.map((l) => (
              <optgroup key={l.id} label={l.name}>
                {l.whole ? <option value={l.id}>{t("whole", { name: l.name })}</option> : null}
                {l.departments.map((d) => (
                  <option key={d.id} value={`${l.id}/${d.id}`}>
                    {d.name}, {l.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </Field>
        <Field id={`${id}-places`} label={t("placesLabel")}>
          <Input
            name="places"
            type="number"
            inputMode="numeric"
            min={1}
            max={50}
            required
            defaultValue={v?.places ?? 1}
          />
        </Field>
        <Field id={`${id}-hours`} label={t("hours")} hint={t("hoursHint")}>
          <Input name="hours" maxLength={200} defaultValue={v?.hours ?? ""} />
        </Field>
        <Field id={`${id}-from`} label={t("payFrom")} hint={t("payHint")}>
          <Input
            name="payFrom"
            inputMode="decimal"
            defaultValue={pounds(v?.pay_from_pence ?? null)}
          />
        </Field>
        <Field id={`${id}-to`} label={t("payTo")}>
          <Input name="payTo" inputMode="decimal" defaultValue={pounds(v?.pay_to_pence ?? null)} />
        </Field>
        <Field id={`${id}-per`} label={t("payPer")}>
          <Select name="payPer" defaultValue={v?.pay_per ?? "hour"}>
            <option value="hour">{t("per.hour")}</option>
            <option value="year">{t("per.year")}</option>
          </Select>
        </Field>
        <Field id={`${id}-why`} label={t("why")}>
          <Select name="why" value={why} onChange={(e) => setWhy(e.target.value)}>
            <option value="new">{t("whys.new")}</option>
            <option value="replaces">{t("whys.replaces")}</option>
          </Select>
        </Field>
        {why === "replaces" ? (
          <Field id={`${id}-replaces`} label={t("replaces")}>
            <Select name="replaces" defaultValue={v?.replaces_id ?? ""}>
              <option value="">{t("nobodyChosen")}</option>
              {v?.replaces_id && !people.some((p) => p.id === v.replaces_id) ? (
                <option value={v.replaces_id}>{v.replaces ?? t("nobody")}</option>
              ) : null}
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
      </div>
      <Field id={`${id}-about`} label={t("about")} hint={t("aboutHint")}>
        <Textarea name="about" rows={5} maxLength={4000} defaultValue={v?.about ?? ""} />
      </Field>
      <Field id={`${id}-look`} label={t("look")} hint={t("lookHint")}>
        <Textarea
          name="look"
          rows={4}
          maxLength={2000}
          value={look}
          onChange={(e) => setLook(e.target.value)}
        />
      </Field>
      <ProtectedNote text={look} />
      <Field id={`${id}-note`} label={t("noteLabel")} hint={t("noteHint")}>
        <Input name="note" maxLength={500} defaultValue={v?.note ?? ""} />
      </Field>
      <div className="grid gap-3 md:grid-cols-2">
        <CheckboxTile
          name="onPage"
          value="on"
          label={t("onPage")}
          hint={t("onPageHint")}
          defaultChecked={v?.on_page ?? true}
        />
        <CheckboxTile
          name="showPay"
          value="on"
          label={t("showPay")}
          hint={t("showPayHint")}
          defaultChecked={v?.show_pay ?? true}
        />
      </div>
      {v && approval ? <p className="text-muted-foreground text-sm">{t("again")}</p> : null}
      <SubmitButton className="self-start max-md:w-full">
        {t(v ? "save" : approval ? "send" : "openIt")}
      </SubmitButton>
    </ActionForm>
  );
}

function Ids({ orgSlug, vacancy }: { orgSlug: string; vacancy: Vacancy }) {
  return (
    <>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="id" value={vacancy.id} />
      <input type="hidden" name="seen" value={vacancy.version} />
    </>
  );
}

export function DecideForm({ orgSlug, vacancy }: { orgSlug: string; vacancy: Vacancy }) {
  const t = useTranslations("hr.hiring.vacancies");
  return (
    <ActionForm action={decideVacancy} className="md:max-w-3xl">
      <Ids orgSlug={orgSlug} vacancy={vacancy} />
      <Field id={`decide-${vacancy.id}`} label={t("decideNote")} hint={t("decideHint")}>
        <Input name="note" maxLength={500} />
      </Field>
      <div className="flex flex-wrap gap-3">
        <SubmitButton name="answer" value="yes">
          {t("approve")}
        </SubmitButton>
        <SubmitButton name="answer" value="no" variant="secondary">
          {t("sendBack")}
        </SubmitButton>
      </div>
    </ActionForm>
  );
}

export function SwitchVacancy({ orgSlug, vacancy }: { orgSlug: string; vacancy: Vacancy }) {
  const t = useTranslations("hr.hiring.vacancies");
  const button = (what: "close" | "show" | "hide", ask?: string) => (
    <ActionForm
      action={async (state, fd) => (!ask || window.confirm(ask) ? switchVacancy(state, fd) : {})}
    >
      <Ids orgSlug={orgSlug} vacancy={vacancy} />
      <input type="hidden" name="what" value={what} />
      <SubmitButton variant="secondary">{t(`switch.${what}`)}</SubmitButton>
    </ActionForm>
  );
  return (
    <div className="flex flex-wrap gap-3">
      {button(vacancy.on_page ? "hide" : "show")}
      {button("close", t("switch.closeAsk"))}
    </div>
  );
}
