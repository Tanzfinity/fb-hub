"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { useKeep } from "@/components/forms/use-keep";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import type { ActionResult } from "@/core/action-result";
import { createClient } from "@/lib/supabase/client";
import {
  addCaseFile,
  addHandler,
  addNote,
  addPerson,
  changeCase,
  holdCase,
  openCase,
  openCaseFile,
  removeCaseFile,
  removeHandler,
  removePerson,
  removeStep,
  saveStep,
  sendCaseMessage,
} from "../actions";
import {
  CASE_FILES_BUCKET,
  CASE_FILE_EXTENSIONS,
  CASE_FILE_MAX_BYTES,
  CASE_KINDS,
  HANDLER_DOES,
  PERSON_ROLES,
  type CaseKind,
  type CaseStep,
  type Colleague,
} from "../shared";

export type CaseRef = { orgSlug: string; caseId: string };
type Action = (state: ActionResult, fd: FormData) => Promise<ActionResult>;

function CaseIds({ orgSlug, caseId }: CaseRef) {
  return (
    <>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="caseId" value={caseId} />
    </>
  );
}

/** One press that takes something away: it asks first. */
function RemoveForm({
  at,
  action,
  fields,
  label,
  name,
  ask,
}: {
  at: CaseRef;
  action: Action;
  fields: Record<string, string>;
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
      <CaseIds {...at} />
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <SubmitButton variant="ghost" className="self-start px-3 max-md:-ml-3">
        <span>
          {label}
          {name ? <span className="sr-only">, {name}</span> : null}
        </span>
      </SubmitButton>
    </ActionForm>
  );
}

/** Somebody who works here (then the app can shut them out), or a name. */
function WhoFields({ id, colleagues }: { id: string; colleagues: Colleague[] }) {
  const t = useTranslations("hr.cases.who");
  const [person, setPerson] = useState("");
  return (
    <>
      <Field id={`${id}-person`} label={t("person")}>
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
        <Field id={`${id}-name`} label={t("name")} hint={t("nameHint")}>
          <Input name="name" maxLength={120} autoComplete="off" />
        </Field>
      )}
    </>
  );
}

function KindSelect({ id, kind }: { id: string; kind?: CaseKind }) {
  const t = useTranslations("hr.cases");
  return (
    <Field id={id} label={t("kind")}>
      <Select name="kind" defaultValue={kind ?? "grievance"}>
        {CASE_KINDS.map((k) => (
          <option key={k} value={k}>
            {t(`kinds.${k}`)}
          </option>
        ))}
      </Select>
    </Field>
  );
}

export function OpenCaseForm({
  orgSlug,
  colleagues,
  locations,
  everywhere,
}: {
  orgSlug: string;
  colleagues: Colleague[];
  locations: { id: string; name: string }[];
  /** Works at every property, so may open a case that belongs to none. */
  everywhere: boolean;
}) {
  const t = useTranslations("hr.cases");
  return (
    <ActionForm action={openCase}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <div className="grid gap-4 md:grid-cols-2">
        <KindSelect id="case-kind" />
        <Field id="case-place" label={t("place")}>
          <Select name="locationId" defaultValue={locations[0]?.id ?? ""}>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
            {everywhere ? <option value="">{t("everywhere")}</option> : null}
          </Select>
        </Field>
        <WhoFields id="case" colleagues={colleagues} />
      </div>
      <p className="text-muted-foreground text-sm">{t("add.about")}</p>
      <SubmitButton className="self-start">{t("add.submit")}</SubmitButton>
    </ActionForm>
  );
}

export function NoteForm(at: CaseRef) {
  const t = useTranslations("hr.cases.notes");
  return (
    <ActionForm action={addNote}>
      <CaseIds {...at} />
      <Field id="case-note" label={t("label")} hint={t("hint")}>
        <Textarea name="text" rows={4} required minLength={2} maxLength={8000} />
      </Field>
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}

export function MessageForm(at: CaseRef) {
  const t = useTranslations("hr.cases.messages");
  return (
    <ActionForm action={sendCaseMessage}>
      <CaseIds {...at} />
      <Field id="case-message" label={t("label")} hint={t("hint")}>
        <Textarea name="text" rows={3} required minLength={2} maxLength={8000} />
      </Field>
      <SubmitButton className="self-start">{t("send")}</SubmitButton>
    </ActionForm>
  );
}

export function StepForm({
  at,
  step,
  handlers,
}: {
  at: CaseRef;
  step?: CaseStep;
  handlers: { user_id: string; name: string }[];
}) {
  const t = useTranslations("hr.cases.steps");
  const id = `step-${step?.id ?? "new"}`;
  const suggested = handlers.find((h) => h.user_id === step?.suggested);
  return (
    <div className="flex flex-col gap-3">
      <ActionForm action={saveStep}>
        <CaseIds {...at} />
        <input type="hidden" name="stepId" value={step?.id ?? ""} />
        <div className="grid gap-4 md:grid-cols-3">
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
          <Field
            id={`${id}-by`}
            label={t("who")}
            hint={suggested ? t("suggested", { name: suggested.name }) : undefined}
          >
            <Select name="by" defaultValue={step?.by ?? ""}>
              <option value="">{t("nobody")}</option>
              {/* No longer handles it, but did this step. */}
              {step?.by && !handlers.some((h) => h.user_id === step.by) ? (
                <option value={step.by}>{step.by_name}</option>
              ) : null}
              {handlers.map((h) => (
                <option key={h.user_id} value={h.user_id}>
                  {h.name}
                </option>
              ))}
            </Select>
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
        <div className="self-start">
          <RemoveForm
            at={at}
            action={removeStep}
            fields={{ stepId: step.id }}
            label={t("remove")}
            ask={t("removeAsk")}
          />
        </div>
      ) : null}
    </div>
  );
}

export function AddPersonForm({ at, colleagues }: { at: CaseRef; colleagues: Colleague[] }) {
  const t = useTranslations("hr.cases.people");
  return (
    <ActionForm action={addPerson}>
      <CaseIds {...at} />
      <Field id="case-role" label={t("role")}>
        <Select name="role" defaultValue="about">
          {PERSON_ROLES.map((r) => (
            <option key={r} value={r}>
              {t(`roles.${r}`)}
            </option>
          ))}
        </Select>
      </Field>
      <WhoFields id="case-add" colleagues={colleagues} />
      <p className="text-muted-foreground text-sm">{t("hint")}</p>
      <SubmitButton className="self-start">{t("add")}</SubmitButton>
    </ActionForm>
  );
}

export function RemovePerson({ at, id, name }: { at: CaseRef; id: string; name: string }) {
  const t = useTranslations("hr.cases.people");
  return (
    <RemoveForm
      at={at}
      action={removePerson}
      fields={{ personId: id }}
      label={t("remove")}
      name={name}
      ask={t("removeAsk", { name })}
    />
  );
}

export function AddHandlerForm({
  at,
  people,
}: {
  at: CaseRef;
  people: { user_id: string; name: string }[];
}) {
  const t = useTranslations("hr.cases.handlers");
  if (!people.length) return <p>{t("nobody")}</p>;
  return (
    <ActionForm action={addHandler}>
      <CaseIds {...at} />
      <Field id="case-handler" label={t("person")}>
        <Select name="userId" defaultValue="" required>
          <option value="">{t("choose")}</option>
          {people.map((p) => (
            <option key={p.user_id} value={p.user_id}>
              {p.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field id="case-does" label={t("does")}>
        <Select name="does" defaultValue="helps">
          {HANDLER_DOES.map((d) => (
            <option key={d} value={d}>
              {t(`doing.${d}`)}
            </option>
          ))}
        </Select>
      </Field>
      <p className="text-muted-foreground text-sm">{t("hint")}</p>
      <SubmitButton className="self-start">{t("add")}</SubmitButton>
    </ActionForm>
  );
}

export function RemoveHandler({
  at,
  id,
  name,
  me,
}: {
  at: CaseRef;
  id: string;
  name: string;
  me: boolean;
}) {
  const t = useTranslations("hr.cases.handlers");
  return (
    <RemoveForm
      at={at}
      action={removeHandler}
      fields={{ userId: id }}
      label={t("remove")}
      name={name}
      ask={me ? t("removeMeAsk") : t("removeAsk", { name })}
    />
  );
}

export function ChangeKindForm({ at, kind }: { at: CaseRef; kind: CaseKind }) {
  const t = useTranslations("hr.cases");
  return (
    <ActionForm action={changeCase}>
      <CaseIds {...at} />
      <KindSelect id="case-change-kind" kind={kind} />
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}

export function StateButton({ at, state }: { at: CaseRef; state: "open" | "closed" }) {
  const t = useTranslations("hr.cases.close");
  return (
    <ActionForm action={changeCase} className="items-start">
      <CaseIds {...at} />
      <input type="hidden" name="state" value={state === "open" ? "closed" : "open"} />
      <SubmitButton variant="secondary">{state === "open" ? t("close") : t("open")}</SubmitButton>
    </ActionForm>
  );
}

export function HoldForm({ at, held }: { at: CaseRef; held: boolean }) {
  const t = useTranslations("hr.cases.hold");
  return (
    <ActionForm action={holdCase}>
      <CaseIds {...at} />
      <p>{t("body")}</p>
      {held ? (
        <input type="hidden" name="reason" value="" />
      ) : (
        <Field id="case-hold" label={t("reason")}>
          <Input name="reason" required minLength={3} maxLength={300} autoComplete="off" />
        </Field>
      )}
      <SubmitButton variant="secondary" className="self-start">
        {held ? t("end") : t("start")}
      </SubmitButton>
    </ActionForm>
  );
}

/** The file goes straight to the private bucket; the storage rule allows only this case's handlers. */
export function FileForm({ at, orgId }: { at: CaseRef; orgId: string }) {
  const t = useTranslations("hr.cases.files");
  const add: Action = async (state, fd) => {
    const no = (message: string): ActionResult => ({ status: "error", message, at: Date.now() });
    const file = fd.get("file");
    if (!(file instanceof File) || !file.size) return no(t("none"));
    const ext = CASE_FILE_EXTENSIONS[file.type];
    if (!ext) return no(t("type"));
    if (file.size > CASE_FILE_MAX_BYTES) return no(t("size"));
    const path = `${orgId}/${at.caseId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await createClient()
      .storage.from(CASE_FILES_BUCKET)
      .upload(path, file, { contentType: file.type, upsert: false });
    if (error) return no(t("notSent"));
    fd.delete("file");
    fd.set("path", path);
    return addCaseFile(state, fd);
  };
  return (
    <ActionForm action={add}>
      <CaseIds {...at} />
      <div className="grid gap-4 md:grid-cols-2">
        <Field id="case-file-title" label={t("name")}>
          <Input name="title" required minLength={2} maxLength={120} autoComplete="off" />
        </Field>
        <Field id="case-file" label={t("file")} hint={t("hint")}>
          <Input
            name="file"
            type="file"
            required
            accept={Object.keys(CASE_FILE_EXTENSIONS).join(",")}
          />
        </Field>
      </div>
      <SubmitButton className="self-start">{t("add")}</SubmitButton>
    </ActionForm>
  );
}

export function FileButtons({
  at,
  id,
  title,
  canRemove,
}: {
  at: CaseRef;
  id: string;
  title: string;
  canRemove: boolean;
}) {
  const t = useTranslations("hr.cases.files");
  const keep = useKeep();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  function open() {
    setError(null);
    start(async () => {
      const fd = new FormData();
      fd.set("orgSlug", at.orgSlug);
      fd.set("fileId", id);
      const result = await keep(() => openCaseFile({}, fd), { repeatable: true });
      if (result.status === "success" && result.value) window.location.assign(result.value);
      else setError(result.message || t("notOpened"));
    });
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button type="button" variant="ghost" className="px-3" disabled={pending} onClick={open}>
        <span>
          {t("open")}
          <span className="sr-only">, {title}</span>
        </span>
      </Button>
      {canRemove ? (
        <RemoveForm
          at={at}
          action={removeCaseFile}
          fields={{ fileId: id }}
          label={t("remove")}
          name={title}
          ask={t("removeAsk")}
        />
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </div>
  );
}
