"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import type { ActionResult } from "@/core/action-result";
import {
  addAffected,
  addChangeNote,
  addPlanner,
  holdChange,
  openChange,
  removeAffected,
  removeChangeStep,
  removePlanner,
  saveChange,
  saveChangeStep,
  setChangeState,
} from "../change-actions";
import {
  CHANGE_KINDS,
  ruleOn,
  type ChangeKind,
  type ChangePlan,
  type ChangeStep,
} from "../changes";

export type ChangeRef = { orgSlug: string; changeId: string };
type Action = (state: ActionResult, fd: FormData) => Promise<ActionResult>;

function Ids({ orgSlug, changeId }: ChangeRef) {
  return (
    <>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="changeId" value={changeId} />
    </>
  );
}

/** One press that takes something away: it asks first. */
function RemoveForm({
  at,
  action,
  field,
  value,
  label,
  name,
  ask,
}: {
  at: ChangeRef;
  action: Action;
  field: string;
  value: string;
  label: string;
  /** Read out after the label: whose row it is. */
  name?: string;
  ask: string;
}) {
  return (
    <ActionForm
      action={async (state, fd) => (window.confirm(ask) ? action(state, fd) : {})}
      className="gap-2"
    >
      <Ids {...at} />
      <input type="hidden" name={field} value={value} />
      <SubmitButton variant="ghost" className="self-start px-3 max-md:-ml-3">
        <span>
          {label}
          {name ? <span className="sr-only">, {name}</span> : null}
        </span>
      </SubmitButton>
    </ActionForm>
  );
}

function KindField({
  id,
  kind,
  onChange,
}: {
  id: string;
  kind: ChangeKind;
  onChange?: (kind: ChangeKind) => void;
}) {
  const t = useTranslations("hr.changes");
  return (
    <Field id={id} label={t("kind")}>
      <Select
        name="kind"
        defaultValue={kind}
        onChange={onChange ? (e) => onChange(e.target.value as ChangeKind) : undefined}
      >
        {CHANGE_KINDS.map((k) => (
          <option key={k} value={k}>
            {t(`kinds.${k}`)}
          </option>
        ))}
      </Select>
    </Field>
  );
}

function TitleField({ id, title }: { id: string; title?: string | null }) {
  const t = useTranslations("hr.changes");
  return (
    <Field id={id} label={t("name")} hint={t("nameHint")}>
      <Input
        name="title"
        defaultValue={title ?? ""}
        minLength={2}
        maxLength={120}
        autoComplete="off"
      />
    </Field>
  );
}

export function OpenChangeForm({
  orgSlug,
  locations,
  everywhere,
}: {
  orgSlug: string;
  locations: { id: string; name: string }[];
  /** Works at every property, so may plan for the whole business. */
  everywhere: boolean;
}) {
  const t = useTranslations("hr.changes");
  return (
    <ActionForm action={openChange}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <div className="grid gap-4 md:grid-cols-2">
        <KindField id="change-kind" kind="redundancy" />
        <Field id="change-place" label={t("place")}>
          <Select name="locationId" defaultValue={locations[0]?.id ?? ""}>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
            {everywhere ? <option value="">{t("everywhere")}</option> : null}
          </Select>
        </Field>
        <TitleField id="change-title" />
      </div>
      <p className="text-muted-foreground text-sm">{t("add.about")}</p>
      <SubmitButton className="self-start">{t("add.submit")}</SubmitButton>
    </ActionForm>
  );
}

/** How many people and when. From the rule of April 2027 it asks for the whole business too. */
export function NumbersForm({ at, plan }: { at: ChangeRef; plan: ChangePlan }) {
  const t = useTranslations("hr.changes");
  const [kind, setKind] = useState(plan.kind);
  const [first, setFirst] = useState(plan.first_on ?? "");
  const redundancy = kind === "redundancy";
  const whole =
    redundancy && ruleOn(plan.rules, { today: plan.today, first: first || null })?.whole_business;
  return (
    <ActionForm action={saveChange}>
      <Ids {...at} />
      <input type="hidden" name="seen" value={plan.version} />
      <div className="grid gap-4 md:grid-cols-2">
        <KindField id="plan-kind" kind={plan.kind} onChange={setKind} />
        <TitleField id="plan-title" title={plan.title} />
        <Field
          id="plan-here"
          label={redundancy ? t("numbers.here") : t("numbers.people")}
          hint={redundancy ? t("numbers.hereHint") : undefined}
        >
          <Input
            name="peopleHere"
            inputMode="numeric"
            pattern="[0-9]{0,6}"
            defaultValue={plan.people_here ?? ""}
            autoComplete="off"
          />
        </Field>
        {whole ? (
          <Field id="plan-whole" label={t("numbers.whole")} hint={t("numbers.wholeHint")}>
            <Input
              name="peopleWhole"
              inputMode="numeric"
              pattern="[0-9]{0,6}"
              defaultValue={plan.people_whole ?? ""}
              autoComplete="off"
            />
          </Field>
        ) : null}
        <Field
          id="plan-starts"
          label={redundancy ? t("numbers.starts") : t("numbers.talks")}
          hint={redundancy ? t("numbers.startsHint") : undefined}
        >
          <Input name="startsOn" type="date" defaultValue={plan.starts_on ?? ""} />
        </Field>
        <Field id="plan-first" label={redundancy ? t("numbers.first") : t("numbers.from")}>
          <Input
            name="firstOn"
            type="date"
            value={first}
            onChange={(e) => setFirst(e.target.value)}
          />
        </Field>
      </div>
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}

export function ChangeStepForm({ at, step }: { at: ChangeRef; step?: ChangeStep }) {
  const t = useTranslations("hr.changes.steps");
  const id = `step-${step?.id ?? "new"}`;
  return (
    <div className="flex flex-col gap-3">
      <ActionForm action={saveChangeStep}>
        <Ids {...at} />
        <input type="hidden" name="stepId" value={step?.id ?? ""} />
        <div className="grid gap-4 md:grid-cols-2">
          {!step?.key || step.title ? (
            <Field id={`${id}-title`} label={t("name")}>
              <Input
                name="title"
                defaultValue={step?.title ?? ""}
                required
                minLength={2}
                maxLength={120}
              />
            </Field>
          ) : null}
          <Field id={`${id}-on`} label={t("date")}>
            <Input name="on" type="date" defaultValue={step?.on ?? ""} />
          </Field>
        </div>
        <label className="flex min-h-11 items-center gap-3 self-start">
          <input
            type="checkbox"
            name="done"
            defaultChecked={step?.done}
            className="accent-primary size-5 shrink-0"
          />
          {t("done")}
        </label>
        <SubmitButton className="self-start">{step ? t("save") : t("add")}</SubmitButton>
      </ActionForm>
      {step ? (
        <RemoveForm
          at={at}
          action={removeChangeStep}
          field="stepId"
          value={step.id}
          label={t("remove")}
          ask={t("removeAsk")}
        />
      ) : null}
    </div>
  );
}

export function AddAffectedForm({
  at,
  colleagues,
}: {
  at: ChangeRef;
  colleagues: { userId: string; name: string; role: string }[];
}) {
  const t = useTranslations("hr.changes.people");
  const [person, setPerson] = useState("");
  return (
    <ActionForm action={addAffected} onSuccess={() => setPerson("")}>
      <Ids {...at} />
      <Field id="affected-person" label={t("person")}>
        <Select name="person" value={person} onChange={(e) => setPerson(e.target.value)}>
          <option value="">{t("notListed")}</option>
          {colleagues.map((c) => (
            <option key={c.userId} value={c.userId}>
              {c.role ? `${c.name}, ${c.role}` : c.name}
            </option>
          ))}
        </Select>
      </Field>
      {person ? null : (
        <Field id="affected-name" label={t("name")} hint={t("nameHint")}>
          <Input name="name" maxLength={120} autoComplete="off" />
        </Field>
      )}
      <p className="text-muted-foreground text-sm">{t("hint")}</p>
      <SubmitButton className="self-start">{t("add")}</SubmitButton>
    </ActionForm>
  );
}

export function RemoveAffected({ at, id, name }: { at: ChangeRef; id: string; name: string }) {
  const t = useTranslations("hr.changes.people");
  return (
    <RemoveForm
      at={at}
      action={removeAffected}
      field="personId"
      value={id}
      label={t("remove")}
      name={name}
      ask={t("removeAsk", { name })}
    />
  );
}

export function AddPlannerForm({
  at,
  people,
}: {
  at: ChangeRef;
  people: { user_id: string; name: string }[];
}) {
  const t = useTranslations("hr.changes.handlers");
  if (!people.length) return <p>{t("nobody")}</p>;
  return (
    <ActionForm action={addPlanner}>
      <Ids {...at} />
      <Field id="change-handler" label={t("person")}>
        <Select name="userId" defaultValue="" required>
          <option value="">{t("choose")}</option>
          {people.map((p) => (
            <option key={p.user_id} value={p.user_id}>
              {p.name}
            </option>
          ))}
        </Select>
      </Field>
      <p className="text-muted-foreground text-sm">{t("hint")}</p>
      <SubmitButton className="self-start">{t("add")}</SubmitButton>
    </ActionForm>
  );
}

export function RemovePlanner({
  at,
  id,
  name,
  me,
}: {
  at: ChangeRef;
  id: string;
  name: string;
  me: boolean;
}) {
  const t = useTranslations("hr.changes.handlers");
  return (
    <RemoveForm
      at={at}
      action={removePlanner}
      field="userId"
      value={id}
      label={t("remove")}
      name={name}
      ask={me ? t("removeMeAsk") : t("removeAsk", { name })}
    />
  );
}

export function ChangeNoteForm(at: ChangeRef) {
  const t = useTranslations("hr.changes.notes");
  return (
    <ActionForm action={addChangeNote}>
      <Ids {...at} />
      <Field id="change-note" label={t("label")} hint={t("hint")}>
        <Textarea name="text" rows={4} required minLength={2} maxLength={8000} />
      </Field>
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}

export function ChangeHoldForm({ at, held }: { at: ChangeRef; held: boolean }) {
  const t = useTranslations("hr.changes.hold");
  return (
    <ActionForm action={holdChange}>
      <Ids {...at} />
      <p>{t("body")}</p>
      {held ? (
        <input type="hidden" name="reason" value="" />
      ) : (
        <Field id="change-hold" label={t("reason")}>
          <Input name="reason" required minLength={3} maxLength={300} autoComplete="off" />
        </Field>
      )}
      <SubmitButton variant="secondary" className="self-start">
        {held ? t("end") : t("start")}
      </SubmitButton>
    </ActionForm>
  );
}

export function ChangeStateButton({ at, state }: { at: ChangeRef; state: "open" | "closed" }) {
  const t = useTranslations("hr.changes.close");
  return (
    <ActionForm action={setChangeState} className="items-start">
      <Ids {...at} />
      <input type="hidden" name="state" value={state === "open" ? "closed" : "open"} />
      <SubmitButton variant="secondary">{state === "open" ? t("close") : t("open")}</SubmitButton>
    </ActionForm>
  );
}
