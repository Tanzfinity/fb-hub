import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import {
  assignImportAction,
  bookAction,
  importAction,
  moveAction,
  publishFormAction,
  recordConsentAction,
  saveRoomAction,
  saveSettingsAction,
  saveTreatmentAction,
  setConsultationsAction,
  setStatusAction,
  setTherapistTreatmentsAction,
} from "../actions";
import type { Person, SpaRoom, SpaTreatment } from "../data";
import { questionsToText, type ConsultQuestion } from "../schemas";

type Option = { id: string; name: string };

function Hidden({ values }: { values: Record<string, string> }) {
  return (
    <>
      {Object.entries(values).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
    </>
  );
}

/** New booking (spa.book). Clash, shift and leave checks run in the database. */
export async function BookForm({
  orgSlug,
  locationId,
  date,
  treatments,
  therapists,
  rooms,
}: {
  orgSlug: string;
  locationId: string;
  date: string;
  treatments: SpaTreatment[];
  therapists: Person[];
  rooms: SpaRoom[];
}) {
  const t = await getTranslations("spa.book");
  return (
    <ActionForm action={bookAction}>
      <Hidden values={{ orgSlug, locationId }} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="spa-book-treatment" label={t("treatment")}>
          <Select name="treatmentId" required defaultValue="">
            <option value="" disabled>
              {t("choose")}
            </option>
            {treatments.map((tr) => (
              <option key={tr.id} value={tr.id}>
                {t("treatmentOption", { name: tr.name, minutes: tr.minutes })}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="spa-book-therapist" label={t("therapist")}>
          <Select name="therapistId" required defaultValue="">
            <option value="" disabled>
              {t("choose")}
            </option>
            {therapists.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="spa-book-room" label={t("room")}>
          <Select name="roomId" required defaultValue="">
            <option value="" disabled>
              {t("choose")}
            </option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field id="spa-book-date" label={t("date")}>
            <Input name="date" type="date" required defaultValue={date} />
          </Field>
          <Field id="spa-book-start" label={t("start")}>
            <Input name="start" type="time" required step={300} />
          </Field>
        </div>
        <Field id="spa-book-guest" label={t("guestName")}>
          <Input name="guestName" required maxLength={80} autoComplete="off" />
        </Field>
        <Field
          id="spa-book-stay"
          label={t("stayRef")}
          hint={t("stayRefHint")}
          optionalLabel={t("optional")}
        >
          <Input name="stayRef" maxLength={20} autoComplete="off" />
        </Field>
      </div>
      <SubmitButton size="md" className="self-start">
        {t("submit")}
      </SubmitButton>
    </ActionForm>
  );
}

/** Move a local booking to another time, therapist or room. */
export async function MoveForm({
  orgSlug,
  appointmentId,
  values,
  therapists,
  rooms,
}: {
  orgSlug: string;
  appointmentId: string;
  values: { therapistId: string | null; roomId: string | null; date: string; start: string };
  therapists: Person[];
  rooms: Option[];
}) {
  const t = await getTranslations("spa.book");
  return (
    <ActionForm action={moveAction}>
      <Hidden values={{ orgSlug, appointmentId }} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="spa-move-therapist" label={t("therapist")}>
          <Select name="therapistId" required defaultValue={values.therapistId ?? ""}>
            {therapists.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="spa-move-room" label={t("room")}>
          <Select name="roomId" required defaultValue={values.roomId ?? ""}>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="spa-move-date" label={t("date")}>
          <Input name="date" type="date" required defaultValue={values.date} />
        </Field>
        <Field id="spa-move-start" label={t("start")}>
          <Input name="start" type="time" required step={300} defaultValue={values.start} />
        </Field>
      </div>
      <SubmitButton size="md" variant="secondary" className="self-start">
        {t("move")}
      </SubmitButton>
    </ActionForm>
  );
}

/** One button per next status (check in, complete, no-show, cancel). */
export async function StatusButtons({
  orgSlug,
  appointmentId,
  statuses,
}: {
  orgSlug: string;
  appointmentId: string;
  statuses: string[];
}) {
  const t = await getTranslations("spa.status");
  return (
    <div className="flex flex-wrap gap-2">
      {statuses.map((s) => (
        <ActionForm key={s} action={setStatusAction} className="contents">
          <Hidden values={{ orgSlug, appointmentId, status: s }} />
          <SubmitButton size="md" variant={s === "cancelled" ? "secondary" : "primary"}>
            {t(`to.${s}` as never)}
          </SubmitButton>
        </ActionForm>
      ))}
    </div>
  );
}

/** Record that the guest gave (or withdrew) consent against the current form version. */
export async function ConsentForm({
  orgSlug,
  appointmentId,
  given,
}: {
  orgSlug: string;
  appointmentId: string;
  given: boolean;
}) {
  const t = await getTranslations("spa.consent");
  return (
    <ActionForm action={recordConsentAction}>
      <Hidden values={{ orgSlug, appointmentId, given: given ? "0" : "1" }} />
      <SubmitButton size="md" variant={given ? "secondary" : "primary"} className="self-start">
        {given ? t("withdraw") : t("record")}
      </SubmitButton>
    </ActionForm>
  );
}

/** Give an imported booking the therapist or room its booking system did not send. */
export async function AssignImportForm({
  orgSlug,
  appointmentId,
  therapistId,
  roomId,
  therapists,
  rooms,
}: {
  orgSlug: string;
  appointmentId: string;
  therapistId: string | null;
  roomId: string | null;
  therapists: Person[];
  rooms: Option[];
}) {
  const t = await getTranslations("spa.book");
  return (
    <ActionForm action={assignImportAction}>
      <Hidden values={{ orgSlug, appointmentId }} />
      <div className="grid gap-4 sm:grid-cols-2">
        {therapistId ? null : (
          <Field id="spa-assign-therapist" label={t("therapist")}>
            <Select name="therapistId" defaultValue="">
              <option value="">{t("leaveEmpty")}</option>
              {therapists.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {roomId ? null : (
          <Field id="spa-assign-room" label={t("room")}>
            <Select name="roomId" defaultValue="">
              <option value="">{t("leaveEmpty")}</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>
      <SubmitButton size="md" className="self-start">
        {t("assign")}
      </SubmitButton>
    </ActionForm>
  );
}

/** Read the booking system now (practice connection in v0). */
export async function ImportForm({ orgSlug, locationId }: { orgSlug: string; locationId: string }) {
  const t = await getTranslations("spa.import");
  return (
    <ActionForm action={importAction}>
      <Hidden values={{ orgSlug, locationId }} />
      <SubmitButton size="md" variant="secondary" className="self-start">
        {t("run")}
      </SubmitButton>
    </ActionForm>
  );
}

// Set-up -------------------------------------------------------------------------------------

export async function RoomForm({
  orgSlug,
  locationId,
  room,
}: {
  orgSlug: string;
  locationId: string;
  room: SpaRoom | null;
}) {
  const t = await getTranslations("spa.setup");
  const key = room?.id ?? "new";
  return (
    <ActionForm action={saveRoomAction}>
      <Hidden values={{ orgSlug, locationId, ...(room ? { roomId: room.id } : {}) }} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`spa-room-name-${key}`} label={t("roomName")}>
          <Input name="name" required maxLength={60} defaultValue={room?.name ?? ""} />
        </Field>
        <Field id={`spa-room-kind-${key}`} label={t("roomKind")}>
          <Select name="kind" defaultValue={room?.kind ?? "treatment"}>
            {(["treatment", "nail_bar", "thermal", "other"] as const).map((k) => (
              <option key={k} value={k}>
                {t(`kinds.${k}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {room ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="archived" defaultChecked={Boolean(room.archived_at)} />
          {t("archived")}
        </label>
      ) : null}
      <SubmitButton size="md" className="self-start">
        {room ? t("save") : t("addRoom")}
      </SubmitButton>
    </ActionForm>
  );
}

export async function TreatmentForm({
  orgSlug,
  locationId,
  treatment,
}: {
  orgSlug: string;
  locationId: string;
  treatment: SpaTreatment | null;
}) {
  const t = await getTranslations("spa.treatments");
  const key = treatment?.id ?? "new";
  return (
    <ActionForm action={saveTreatmentAction}>
      <Hidden
        values={{ orgSlug, locationId, ...(treatment ? { treatmentId: treatment.id } : {}) }}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id={`spa-tr-name-${key}`} label={t("name")}>
          <Input name="name" required maxLength={80} defaultValue={treatment?.name ?? ""} />
        </Field>
        <Field id={`spa-tr-minutes-${key}`} label={t("minutes")}>
          <Input
            name="minutes"
            type="number"
            inputMode="numeric"
            min={5}
            max={480}
            required
            defaultValue={treatment?.minutes ?? 60}
          />
        </Field>
        <Field
          id={`spa-tr-code-${key}`}
          label={t("code")}
          hint={t("codeHint")}
          optionalLabel={t("optional")}
        >
          <Input name="code" maxLength={40} defaultValue={treatment?.external_code ?? ""} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="needsConsultation"
          defaultChecked={treatment?.needs_consultation ?? false}
        />
        {t("needsConsultation")}
      </label>
      {treatment ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="archived" defaultChecked={Boolean(treatment.archived_at)} />
          {t("archived")}
        </label>
      ) : null}
      <SubmitButton size="md" className="self-start">
        {treatment ? t("save") : t("add")}
      </SubmitButton>
    </ActionForm>
  );
}

/** Which treatments one person does (a person with any is a therapist). */
export async function TherapistLinksForm({
  orgSlug,
  person,
  treatments,
  linked,
}: {
  orgSlug: string;
  person: Person;
  treatments: SpaTreatment[];
  linked: Set<string>;
}) {
  const t = await getTranslations("spa.treatments");
  return (
    <ActionForm action={setTherapistTreatmentsAction}>
      <Hidden values={{ orgSlug, membershipId: person.id }} />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold">{person.name}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {treatments.map((tr) => (
            <label key={tr.id} className="flex min-h-11 items-center gap-2 text-sm sm:min-h-0">
              <input
                type="checkbox"
                name="treatments"
                value={tr.id}
                defaultChecked={linked.has(tr.id)}
              />
              {tr.name}
            </label>
          ))}
        </div>
      </fieldset>
      <SubmitButton size="md" variant="secondary" className="self-start">
        {t("saveLinks")}
      </SubmitButton>
    </ActionForm>
  );
}

export async function SettingsForm({
  orgSlug,
  locationId,
  departments,
  departmentId,
  idleMinutes,
}: {
  orgSlug: string;
  locationId: string;
  departments: Option[];
  departmentId: string | null;
  idleMinutes: number;
}) {
  const t = await getTranslations("spa.setup");
  return (
    <ActionForm action={saveSettingsAction}>
      <Hidden values={{ orgSlug, locationId }} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="spa-set-department" label={t("department")} hint={t("departmentHint")}>
          <Select name="departmentId" required defaultValue={departmentId ?? ""}>
            <option value="" disabled>
              {t("choose")}
            </option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="spa-set-idle" label={t("idleMinutes")} hint={t("idleHint")}>
          <Input
            name="idleMinutes"
            type="number"
            inputMode="numeric"
            min={1}
            max={60}
            required
            defaultValue={idleMinutes}
          />
        </Field>
      </div>
      <SubmitButton size="md" className="self-start">
        {t("save")}
      </SubmitButton>
    </ActionForm>
  );
}

/** Switch consultations on (needs the DPIA sign-off and a retention period) or off. */
export async function ConsultationsForm({
  orgSlug,
  locationId,
  enabled,
  retentionMonths,
}: {
  orgSlug: string;
  locationId: string;
  enabled: boolean;
  retentionMonths: number | null;
}) {
  const t = await getTranslations("spa.setup");
  return (
    <ActionForm action={setConsultationsAction}>
      <Hidden values={{ orgSlug, locationId, enabled: enabled ? "0" : "1" }} />
      <Field id="spa-set-retention" label={t("retention")} hint={t("retentionHint")}>
        <Input
          name="retentionMonths"
          type="number"
          inputMode="numeric"
          min={1}
          max={120}
          required
          defaultValue={retentionMonths ?? 24}
        />
      </Field>
      {enabled ? null : (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="dpiaSignedOff" className="mt-1" required />
          <span>{t("dpiaConfirm")}</span>
        </label>
      )}
      <SubmitButton size="md" variant={enabled ? "secondary" : "primary"} className="self-start">
        {enabled ? t("switchOff") : t("switchOn")}
      </SubmitButton>
    </ActionForm>
  );
}

export async function ConsentFormEditor({
  orgSlug,
  locationId,
  title,
  body,
}: {
  orgSlug: string;
  locationId: string;
  title: string;
  body: string;
}) {
  const t = await getTranslations("spa.setup");
  return (
    <ActionForm action={publishFormAction}>
      <Hidden values={{ orgSlug, locationId, form: "consent" }} />
      <Field id="spa-consent-title" label={t("consentTitle")}>
        <Input name="title" required maxLength={120} defaultValue={title} />
      </Field>
      <Field id="spa-consent-body" label={t("consentBody")}>
        <Textarea name="body" required maxLength={10000} rows={6} defaultValue={body} />
      </Field>
      <SubmitButton size="md" className="self-start">
        {t("publish")}
      </SubmitButton>
    </ActionForm>
  );
}

export async function ConsultFormEditor({
  orgSlug,
  locationId,
  questions,
}: {
  orgSlug: string;
  locationId: string;
  questions: ConsultQuestion[];
}) {
  const t = await getTranslations("spa.setup");
  return (
    <ActionForm action={publishFormAction}>
      <Hidden values={{ orgSlug, locationId, form: "consult" }} />
      <Field id="spa-consult-questions" label={t("questions")} hint={t("questionsHint")}>
        <Textarea
          name="questions"
          required
          rows={8}
          maxLength={20000}
          defaultValue={questions.length ? questionsToText(questions) : t("starterQuestions")}
        />
      </Field>
      <SubmitButton size="md" className="self-start">
        {t("publish")}
      </SubmitButton>
    </ActionForm>
  );
}
