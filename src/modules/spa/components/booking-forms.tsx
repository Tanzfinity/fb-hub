// Spa booking forms: booking status, posting, voucher restore, guest-data erase, waitlist and
// vouchers. Each action checks the permission on the server and the database function checks
// it again; hiding a form is never the control.
import { isoToLondonLocal } from "@/core/time";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import {
  eraseBookingAction,
  eraseConsultationAction,
  issueVoucherAction,
  markPostedAction,
  restoreVoucherAction,
  saveWaitlistAction,
  setBookingStatusAction,
  setVoucherPriceAction,
  setWaitlistStatusAction,
  voidVoucherAction,
} from "../actions";
import { PAID_BY, priceNow, type PriceNow } from "../voucher-price";
import type { SpaBooking, SpaPackage, SpaTreatment, SpaWaitlistEntry } from "../data";

function Hidden({ values }: { values: Record<string, string> }) {
  return (
    <>
      {Object.entries(values).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
    </>
  );
}

/** What can follow each booking status (the database enforces the same rules). */
export const BOOKING_NEXT: Record<SpaBooking["status"], string[]> = {
  requested: ["confirmed", "cancelled"],
  confirmed: ["checked_in", "no_show", "cancelled"],
  checked_in: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
  no_show: [],
};

export async function BookingStatusButtons({
  orgSlug,
  bookingId,
  arrived,
  statuses,
  request = false,
  name,
}: {
  orgSlug: string;
  bookingId: string;
  /** Guests the page shows as checked in: somebody who arrived since is not cancelled from it. */
  arrived: number;
  statuses: string[];
  /** The booking is a request: refusing it is "Decline", not "Cancel". */
  request?: boolean;
  /** Names the booking for screen readers when several share a list. */
  name?: string;
}) {
  const t = await getTranslations("spa.bookings.to");
  const tb = await getTranslations("spa.bookings");
  return (
    <div className="flex flex-wrap gap-2">
      {statuses.map((s) => (
        <ActionForm key={s} action={setBookingStatusAction} className="contents">
          <Hidden values={{ orgSlug, bookingId, status: s, seenArrived: String(arrived) }} />
          <SubmitButton
            size="md"
            variant={s === "cancelled" || s === "no_show" ? "secondary" : "primary"}
            aria-label={
              request && name
                ? tb(s === "cancelled" ? "declineNamed" : "acceptNamed", { name })
                : undefined
            }
          >
            {request && s === "cancelled" ? tb("decline") : t(s as never)}
          </SubmitButton>
        </ActionForm>
      ))}
    </div>
  );
}

export async function MarkPostedButton({
  orgSlug,
  bookingId,
  label,
}: {
  orgSlug: string;
  bookingId: string;
  /** Names the booking for screen readers when several buttons share a list. */
  label?: string;
}) {
  const t = await getTranslations("spa.bookings");
  return (
    <ActionForm action={markPostedAction} className="contents">
      <Hidden values={{ orgSlug, bookingId }} />
      <SubmitButton size="sm" variant="secondary" aria-label={label}>
        {t("markPosted")}
      </SubmitButton>
    </ActionForm>
  );
}

export async function RestoreVoucherButton({
  orgSlug,
  bookingId,
}: {
  orgSlug: string;
  bookingId: string;
}) {
  const t = await getTranslations("spa.vouchers");
  return (
    <ActionForm action={restoreVoucherAction}>
      <Hidden values={{ orgSlug, bookingId }} />
      <p className="text-muted-foreground text-sm">{t("restoreHint")}</p>
      <SubmitButton size="md" variant="secondary" className="self-start">
        {t("restore")}
      </SubmitButton>
    </ActionForm>
  );
}

/** Erase on request: a confirming tick box, then the guest's details are blanked (logged). */
export async function EraseForm({
  orgSlug,
  kind,
  id,
}: {
  orgSlug: string;
  kind: "booking" | "consultation";
  id: string;
}) {
  const t = await getTranslations("spa.erase");
  return (
    <ActionForm action={kind === "booking" ? eraseBookingAction : eraseConsultationAction}>
      <Hidden values={{ orgSlug, [kind === "booking" ? "bookingId" : "appointmentId"]: id }} />
      <label className="flex min-h-11 items-start gap-2 text-sm">
        <input type="checkbox" name="confirm" required className="mt-0.5 size-5 shrink-0" />
        {kind === "booking" ? t("confirmBooking") : t("confirmConsultation")}
      </label>
      <SubmitButton size="md" variant="destructive" className="self-start">
        {t("button")}
      </SubmitButton>
    </ActionForm>
  );
}

/** Add a guest to the waitlist for a day (optionally a treatment or package and a time window). */
export async function WaitlistForm({
  orgSlug,
  locationId,
  date,
  treatments,
  packages,
}: {
  orgSlug: string;
  locationId: string;
  date: string;
  treatments: SpaTreatment[];
  packages: SpaPackage[];
}) {
  const t = await getTranslations("spa.waitlist");
  return (
    <ActionForm action={saveWaitlistAction}>
      <Hidden values={{ orgSlug, locationId }} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="spa-wl-name" label={t("guestName")}>
          <Input name="guestName" required maxLength={80} autoComplete="off" />
        </Field>
        <Field id="spa-wl-date" label={t("date")}>
          <Input name="date" type="date" required defaultValue={date} />
        </Field>
        <Field id="spa-wl-item" label={t("item")} optionalLabel={t("optional")}>
          <Select name="item" defaultValue="">
            <option value="">{t("anything")}</option>
            {treatments.length ? (
              <optgroup label={t("treatments")}>
                {treatments.map((tr) => (
                  <option key={tr.id} value={`t:${tr.id}`}>
                    {tr.name}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {packages.length ? (
              <optgroup label={t("packages")}>
                {packages.map((p) => (
                  <option key={p.id} value={`p:${p.id}`}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field id="spa-wl-earliest" label={t("earliest")} optionalLabel={t("optional")}>
            <Input name="earliest" type="time" step={300} />
          </Field>
          <Field id="spa-wl-latest" label={t("latest")} optionalLabel={t("optional")}>
            <Input name="latest" type="time" step={300} />
          </Field>
        </div>
        <Field id="spa-wl-email" label={t("email")} optionalLabel={t("optional")}>
          <Input name="guestEmail" type="email" maxLength={254} autoComplete="off" />
        </Field>
        <Field id="spa-wl-phone" label={t("phone")} optionalLabel={t("optional")}>
          <Input name="guestPhone" type="tel" maxLength={30} autoComplete="off" />
        </Field>
      </div>
      <Field
        id="spa-wl-notes"
        label={t("notes")}
        hint={t("notesHint")}
        optionalLabel={t("optional")}
      >
        <Textarea name="notes" maxLength={500} rows={3} />
      </Field>
      <SubmitButton size="md" className="self-start">
        {t("add")}
      </SubmitButton>
    </ActionForm>
  );
}

const WAITLIST_NEXT: Record<SpaWaitlistEntry["status"], SpaWaitlistEntry["status"][]> = {
  open: ["offered", "booked", "closed"],
  offered: ["booked", "open", "closed"],
  booked: ["open"],
  closed: ["open"],
};

export async function WaitlistStatusButtons({
  orgSlug,
  entry,
  name,
}: {
  orgSlug: string;
  entry: SpaWaitlistEntry;
  name: string;
}) {
  const t = await getTranslations("spa.waitlist");
  return (
    <div className="flex flex-wrap gap-2">
      {WAITLIST_NEXT[entry.status].map((s) => (
        <ActionForm key={s} action={setWaitlistStatusAction} hideSuccess className="contents">
          <Hidden values={{ orgSlug, waitlistId: entry.id, status: s }} />
          <SubmitButton size="sm" variant="secondary" aria-label={t(`toNamed.${s}`, { name })}>
            {t(`to.${s}`)}
          </SubmitButton>
        </ActionForm>
      ))}
    </div>
  );
}

/** What was paid for a voucher, the day and how: when it is issued, or later on. */
async function PriceFields({
  id,
  today,
  now,
  paidOn = today,
}: {
  id: string;
  today: string;
  now?: PriceNow;
  /** The day that is suggested. */
  paidOn?: string;
}) {
  const t = await getTranslations("spa.vouchers");
  const paid = now?.paid_pence ?? null;
  return (
    <>
      <Field id={`${id}-paid`} label={t("paid.title")}>
        <Select name="paid" defaultValue={paid === null ? "" : paid ? "paid" : "free"} required>
          <option value="">{t("choose")}</option>
          <option value="paid">{t("paid.paid")}</option>
          <option value="free">{t("paid.free")}</option>
        </Select>
      </Field>
      <Field id={`${id}-price`} label={t("paid.price")} hint={t("paid.priceHint")}>
        <Input
          name="price"
          inputMode="decimal"
          maxLength={12}
          autoComplete="off"
          defaultValue={paid ? (paid / 100).toFixed(2) : ""}
        />
      </Field>
      <Field id={`${id}-paid-on`} label={t("paid.on")}>
        <Input name="paidOn" type="date" max={today} defaultValue={now?.paid_on ?? paidOn} />
      </Field>
      <Field id={`${id}-paid-by`} label={t("paid.by")}>
        <Select name="paidBy" defaultValue={now?.paid_by ?? ""}>
          <option value="">{t("choose")}</option>
          {PAID_BY.map((by) => (
            <option key={by} value={by}>
              {t(`paid.methods.${by}`)}
            </option>
          ))}
        </Select>
      </Field>
    </>
  );
}

/** Record or correct what was paid for a voucher (spa.manage). */
export async function VoucherPriceForm({
  orgSlug,
  voucher,
  today,
}: {
  orgSlug: string;
  voucher: PriceNow & { id: string; issued_at: string };
  today: string;
}) {
  const t = await getTranslations("spa.vouchers.paid");
  return (
    <ActionForm action={setVoucherPriceAction}>
      <Hidden values={{ orgSlug, voucherId: voucher.id, was: priceNow(voucher) }} />
      <div className="grid gap-4 sm:grid-cols-2">
        <PriceFields
          id={`spa-price-${voucher.id}`}
          today={today}
          now={voucher}
          paidOn={isoToLondonLocal(voucher.issued_at).slice(0, 10)}
        />
      </div>
      <p className="text-muted-foreground text-sm">{t("past")}</p>
      <SubmitButton size="md" className="self-start">
        {t("record")}
      </SubmitButton>
    </ActionForm>
  );
}

/** Issue a gift voucher sold in person (spa.manage). Buyer name only; no contact details. */
export async function IssueVoucherForm({
  orgSlug,
  locationId,
  locationName,
  treatments,
  minExpiry,
  askPrice,
}: {
  orgSlug: string;
  locationId: string;
  locationName: string;
  treatments: SpaTreatment[];
  /** Today. */
  minExpiry: string;
  /** With Finance the price is asked for, because it is money held until the voucher is used. */
  askPrice: boolean;
}) {
  const t = await getTranslations("spa.vouchers");
  return (
    <ActionForm action={issueVoucherAction}>
      <Hidden values={{ orgSlug }} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="spa-v-kind" label={t("kind")}>
          <Select name="kind" defaultValue="value">
            <option value="value">{t("kinds.value")}</option>
            <option value="treatment">{t("kinds.treatment")}</option>
          </Select>
        </Field>
        <Field id="spa-v-where" label={t("where")}>
          <Select name="locationId" defaultValue={locationId}>
            <option value={locationId}>{locationName}</option>
            <option value="">{t("allProperties")}</option>
          </Select>
        </Field>
        <Field id="spa-v-value" label={t("value")} hint={t("valueHint")}>
          <Input name="value" inputMode="decimal" maxLength={12} autoComplete="off" />
        </Field>
        <Field id="spa-v-treatment" label={t("treatment")} hint={t("treatmentHint")}>
          <Select name="treatmentId" defaultValue="">
            <option value="">{t("choose")}</option>
            {treatments.map((tr) => (
              <option key={tr.id} value={tr.id}>
                {tr.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="spa-v-expires" label={t("expires")}>
          <Input name="expiresOn" type="date" required min={minExpiry} />
        </Field>
        <Field id="spa-v-purpose" label={t("purpose")} hint={t("purposeHint")}>
          <Select name="purpose" defaultValue="multi">
            <option value="multi">{t("purposes.multi")}</option>
            <option value="single">{t("purposes.single")}</option>
          </Select>
        </Field>
        <Field
          id="spa-v-buyer"
          label={t("buyer")}
          hint={t("buyerHint")}
          optionalLabel={t("optional")}
        >
          <Input name="buyerName" maxLength={80} autoComplete="off" />
        </Field>
        {askPrice ? <PriceFields id="spa-v" today={minExpiry} /> : null}
      </div>
      <SubmitButton size="md" className="self-start">
        {t("issue")}
      </SubmitButton>
    </ActionForm>
  );
}

export async function VoidVoucherForm({
  orgSlug,
  voucherId,
}: {
  orgSlug: string;
  voucherId: string;
}) {
  const t = await getTranslations("spa.vouchers");
  return (
    <ActionForm action={voidVoucherAction}>
      <Hidden values={{ orgSlug, voucherId }} />
      <Field id={`spa-void-${voucherId}`} label={t("voidReason")}>
        <Input name="reason" required maxLength={200} autoComplete="off" />
      </Field>
      <SubmitButton size="md" variant="destructive" className="self-start">
        {t("void")}
      </SubmitButton>
    </ActionForm>
  );
}
