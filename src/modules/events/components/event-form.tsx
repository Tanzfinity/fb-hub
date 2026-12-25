import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import type { Person } from "@/core/people";
import { isoToLondonLocal } from "@/core/time";
import { saveEvent } from "../actions";
import { EVENT_TYPES, LAYOUTS, type EventType, type Layout } from "../constants";
import type { Space, TemplateChoice } from "../data";
import { fieldsToShow, type EventField } from "../fields";
import { ExtraDetails } from "./extra-details";
import { TemplatePicker } from "./template-picker";

export type EventFormValues = {
  id: string | null;
  location_id: string;
  space_id: string | null;
  title: string;
  event_type: EventType;
  starts_at: string | null;
  ends_at: string | null;
  guests: number | null;
  final_numbers_due: string | null;
  layout: Layout | null;
  team_notes: string | null;
  coordinator_id: string | null;
  contact_name: string | null;
  company: string | null;
  phone: string | null;
  email: string | null;
  quoted_total_pence: number | null;
  deposit_pence: number | null;
  deposit_due_on: string | null;
  deposit_paid_on: string | null;
  sales_notes: string | null;
  /** When the details above were saved (an existing booking). */
  details_saved_at?: string | null;
};

const pounds = (p: number | null) => (p === null ? "" : (p / 100).toFixed(2));

/**
 * Take or change a booking, with the organiser's details (events managers). The booking itself
 * saves without JavaScript; the extra details and the template suggestion need it (the extra
 * details stay disabled until the page has loaded, so nothing typed is lost).
 */
export async function EventForm({
  orgSlug,
  values,
  spaces,
  people,
  fields = [],
  answers = {},
  templates = null,
  enquiryId = null,
}: {
  orgSlug: string;
  values: EventFormValues;
  spaces: Space[];
  people: Person[];
  fields?: EventField[];
  answers?: Record<string, string>;
  /** Templates to choose from on a new booking; null on an existing booking. */
  templates?: TemplateChoice[] | null;
  /** The website enquiry this new booking answers. */
  enquiryId?: string | null;
}) {
  const t = await getTranslations("events.form");
  const te = await getTranslations("events");
  const optional = (
    <span className="text-muted-foreground ml-1 font-normal">({te("optional")})</span>
  );
  const shownFields = fieldsToShow(fields, answers);
  const rooms = spaces.filter((s) => !s.archived_at || s.id === values.space_id);
  return (
    <ActionForm action={saveEvent} className="gap-6">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      {values.id ? (
        <>
          <input type="hidden" name="eventId" value={values.id} />
          <input type="hidden" name="seen" value={values.details_saved_at ?? ""} />
        </>
      ) : (
        <input type="hidden" name="locationId" value={values.location_id} />
      )}
      {enquiryId ? <input type="hidden" name="enquiryId" value={enquiryId} /> : null}

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-3 text-[17px] font-bold">{t("booking")}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2 sm:col-span-2">
            <Label htmlFor="ev-title">{t("title")}</Label>
            <Input
              id="ev-title"
              name="title"
              required
              minLength={2}
              maxLength={120}
              defaultValue={values.title}
              placeholder={t("titlePlaceholder")}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="ev-type">{t("type")}</Label>
            <Select id="ev-type" name="eventType" defaultValue={values.event_type}>
              {EVENT_TYPES.map((k) => (
                <option key={k} value={k}>
                  {te(`types.${k}`)}
                </option>
              ))}
            </Select>
          </div>
          {!values.id && templates ? (
            <TemplatePicker choices={templates} initialType={values.event_type} />
          ) : null}
          <div className="flex flex-col gap-2">
            <Label htmlFor="ev-room">
              {t("room")}
              {optional}
            </Label>
            <Select id="ev-room" name="spaceId" defaultValue={values.space_id ?? ""}>
              <option value="">{t("noRoom")}</option>
              {rooms.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.capacity_seated
                    ? t("roomOption", { name: s.name, seated: s.capacity_seated })
                    : s.name}
                </option>
              ))}
            </Select>
          </div>
          {/* Starts and Finishes always share a row. */}
          <div className="flex flex-col gap-2 sm:col-start-1">
            <Label htmlFor="ev-start">{t("starts")}</Label>
            <Input
              id="ev-start"
              name="startsAt"
              type="datetime-local"
              required
              defaultValue={isoToLondonLocal(values.starts_at)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="ev-end">{t("ends")}</Label>
            <Input
              id="ev-end"
              name="endsAt"
              type="datetime-local"
              required
              defaultValue={isoToLondonLocal(values.ends_at)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="ev-guests">{t("guests")}</Label>
            <Input
              id="ev-guests"
              name="guests"
              inputMode="numeric"
              required
              defaultValue={values.guests ?? ""}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="ev-layout">
              {t("layout")}
              {optional}
            </Label>
            <Select id="ev-layout" name="layout" defaultValue={values.layout ?? ""}>
              <option value="">{t("noLayout")}</option>
              {LAYOUTS.map((k) => (
                <option key={k} value={k}>
                  {te(`layouts.${k}`)}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="ev-numbers-due">
              {t("numbersDue")}
              {optional}
            </Label>
            <Input
              id="ev-numbers-due"
              name="finalNumbersDue"
              type="date"
              defaultValue={values.final_numbers_due ?? ""}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="ev-coordinator">
              {t("coordinator")}
              {optional}
            </Label>
            <Select
              id="ev-coordinator"
              name="coordinatorId"
              defaultValue={values.coordinator_id ?? ""}
            >
              <option value="">{t("noCoordinator")}</option>
              {people.map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="ev-team-notes">
            {t("teamNotes")}
            {optional}
          </Label>
          <Textarea
            id="ev-team-notes"
            name="teamNotes"
            rows={3}
            maxLength={2000}
            defaultValue={values.team_notes ?? ""}
            aria-describedby="ev-team-notes-hint"
          />
          <p id="ev-team-notes-hint" className="text-muted-foreground text-sm">
            {t("teamNotesHint")}
          </p>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-1 text-[17px] font-bold">{t("organiser")}</legend>
        <p className="text-muted-foreground text-sm">{t("organiserHint")}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="ev-contact">
              {t("contactName")}
              {optional}
            </Label>
            <Input
              id="ev-contact"
              name="contactName"
              maxLength={120}
              defaultValue={values.contact_name ?? ""}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="ev-company">
              {t("company")}
              {optional}
            </Label>
            <Input
              id="ev-company"
              name="company"
              maxLength={120}
              defaultValue={values.company ?? ""}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="ev-phone">
              {t("phone")}
              {optional}
            </Label>
            <Input
              id="ev-phone"
              name="phone"
              type="tel"
              maxLength={40}
              defaultValue={values.phone ?? ""}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="ev-email">
              {t("email")}
              {optional}
            </Label>
            <Input
              id="ev-email"
              name="email"
              type="email"
              maxLength={200}
              defaultValue={values.email ?? ""}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="ev-quoted">
              {t("quoted")}
              {optional}
            </Label>
            <Input
              id="ev-quoted"
              name="quoted"
              inputMode="decimal"
              defaultValue={pounds(values.quoted_total_pence)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="ev-deposit">
              {t("deposit")}
              {optional}
            </Label>
            <Input
              id="ev-deposit"
              name="deposit"
              inputMode="decimal"
              defaultValue={pounds(values.deposit_pence)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="ev-deposit-due">
              {t("depositDue")}
              {optional}
            </Label>
            <Input
              id="ev-deposit-due"
              name="depositDueOn"
              type="date"
              defaultValue={values.deposit_due_on ?? ""}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="ev-deposit-paid">
              {t("depositPaid")}
              {optional}
            </Label>
            <Input
              id="ev-deposit-paid"
              name="depositPaidOn"
              type="date"
              defaultValue={values.deposit_paid_on ?? ""}
            />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="ev-sales-notes">
            {t("salesNotes")}
            {optional}
          </Label>
          <Textarea
            id="ev-sales-notes"
            name="salesNotes"
            rows={3}
            maxLength={2000}
            defaultValue={values.sales_notes ?? ""}
          />
        </div>
      </fieldset>

      {shownFields.length > 0 ? <ExtraDetails fields={shownFields} initial={answers} /> : null}

      <SubmitButton className="self-start">{values.id ? t("save") : t("create")}</SubmitButton>
    </ActionForm>
  );
}
