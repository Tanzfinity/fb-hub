"use client";

// The booking panel: one booking with its guests, treatments (or a package), times,
// therapists, rooms, payment and voucher. It only collects values; `spa_book_booking`
// checks every slot, room place, package and voucher again under the diary lock.
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, Trash2 } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { formatPence } from "@/core/money";
import { bookBookingAction } from "../actions";
import { MAX_LINES } from "../booking";

export type PanelTreatment = {
  id: string;
  name: string;
  minutes: number;
  guests: number;
  needsTherapist: boolean;
  /** Turnover after it, in minutes (the treatment's own or the spa default). */
  turnover: number;
  pricePence: number;
};
export type PanelPackage = { id: string; name: string; pricePence: number; items: string[] };
export type PanelRoom = { id: string; name: string; capacity: number };
export type PanelPerson = { id: string; name: string };
export type PanelPrefill = {
  treatmentId?: string;
  start?: string;
  therapistId?: string;
  roomId?: string;
};

type Line = {
  key: number;
  guestLabel: string;
  treatmentId: string;
  start: string;
  therapistId: string;
  therapist2Id: string;
  roomId: string;
};

const toMinutes = (hhmm: string) => {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const toHhmm = (minutes: number) => {
  const m = Math.min(Math.max(minutes, 0), 23 * 60 + 55);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

export function BookingPanel({
  orgSlug,
  locationId,
  date,
  treatments,
  packages,
  therapists,
  rooms,
  prefill,
  canOverride,
}: {
  orgSlug: string;
  locationId: string;
  date: string;
  treatments: PanelTreatment[];
  packages: PanelPackage[];
  therapists: PanelPerson[];
  rooms: PanelRoom[];
  prefill: PanelPrefill;
  /** spa.manage: may take an expired voucher (the database checks and logs it). */
  canOverride: boolean;
}) {
  const t = useTranslations("spa.bookings.panel");
  const byId = new Map(treatments.map((tr) => [tr.id, tr]));
  const [nextKey, setNextKey] = useState(1);
  const blankLine = (key: number, over: Partial<Line> = {}): Line => ({
    key,
    guestLabel: "",
    treatmentId: "",
    start: "",
    therapistId: "",
    therapist2Id: "",
    roomId: "",
    ...over,
  });
  const first = (): Line[] => [
    blankLine(0, {
      treatmentId: prefill.treatmentId ?? "",
      start: prefill.start ?? "",
      therapistId: prefill.therapistId ?? "",
      roomId: prefill.roomId ?? "",
    }),
  ];
  const [lines, setLines] = useState<Line[]>(first);
  const [packageId, setPackageId] = useState("");
  const [payment, setPayment] = useState("unpaid");
  const pkg = packages.find((p) => p.id === packageId) ?? null;

  const keys = (n: number) => {
    const start = nextKey;
    setNextKey(start + n);
    return Array.from({ length: n }, (_, i) => start + i);
  };
  const update = (key: number, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const remove = (key: number) =>
    setLines((ls) => (ls.length > 1 ? ls.filter((l) => l.key !== key) : ls));

  /** The package's treatments in order, back to back from `from`, for one guest. */
  const packageLines = (p: PanelPackage, from: string, label: string, base: Partial<Line>) => {
    let at = toMinutes(from);
    return keys(p.items.length).map((key, i) => {
      const tr = byId.get(p.items[i]);
      const line = blankLine(key, {
        ...base,
        guestLabel: label,
        treatmentId: p.items[i],
        start: at === null ? "" : toHhmm(at),
      });
      if (at !== null && tr) at += tr.minutes + tr.turnover;
      return line;
    });
  };
  const choosePackage = (id: string) => {
    setPackageId(id);
    const p = packages.find((x) => x.id === id);
    if (!p) {
      setLines(first());
      return;
    }
    const from = lines[0]?.start || prefill.start || "";
    setLines(
      packageLines(p, from, "", {
        therapistId: lines[0]?.therapistId ?? "",
        roomId: lines[0]?.roomId ?? "",
      }),
    );
  };
  const addGuest = () => {
    if (!pkg || lines.length + pkg.items.length > MAX_LINES) return;
    const guests = new Set(lines.map((l) => l.guestLabel)).size;
    setLines((ls) => [
      ...ls,
      ...packageLines(pkg, ls[0]?.start ?? "", t("guestN", { n: guests + 1 }), {}),
    ]);
  };
  const addLine = () => {
    if (lines.length >= MAX_LINES) return;
    const last = lines.at(-1);
    const tr = last ? byId.get(last.treatmentId) : undefined;
    const at = last ? toMinutes(last.start) : null;
    const [key] = keys(1);
    setLines((ls) => [
      ...ls,
      blankLine(key, {
        start: at !== null && tr ? toHhmm(at + tr.minutes + tr.turnover) : "",
        guestLabel: last?.guestLabel ?? "",
      }),
    ]);
  };
  const reset = () => {
    setPackageId("");
    setPayment("unpaid");
    setLines(first());
  };

  const estimate = pkg
    ? pkg.pricePence * Math.max(1, new Set(lines.map((l) => l.guestLabel)).size)
    : lines.reduce((sum, l) => {
        const tr = byId.get(l.treatmentId);
        return sum + (tr ? tr.pricePence * (tr.guests === 2 ? 2 : 1) : 0);
      }, 0);

  return (
    <ActionForm action={bookBookingAction} onSuccess={reset}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-3 text-base font-semibold">{t("guest")}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="spa-bp-guest" label={t("guestName")} hint={t("guestNameHint")}>
            <Input name="guestName" required maxLength={80} autoComplete="off" />
          </Field>
          <Field
            id="spa-bp-stay"
            label={t("stayRef")}
            hint={t("stayRefHint")}
            optionalLabel={t("optional")}
          >
            <Input
              name="stayRef"
              maxLength={20}
              autoComplete="off"
              required={payment === "room_charge"}
            />
          </Field>
          <Field id="spa-bp-email" label={t("email")} optionalLabel={t("optional")}>
            <Input name="guestEmail" type="email" maxLength={254} autoComplete="off" />
          </Field>
          <Field id="spa-bp-phone" label={t("phone")} optionalLabel={t("optional")}>
            <Input name="guestPhone" type="tel" maxLength={30} autoComplete="off" />
          </Field>
          <Field id="spa-bp-source" label={t("source")}>
            <Select name="source" defaultValue="desk">
              <option value="desk">{t("sources.desk")}</option>
              <option value="phone">{t("sources.phone")}</option>
            </Select>
          </Field>
          <Field id="spa-bp-date" label={t("date")}>
            <Input name="date" type="date" required defaultValue={date} />
          </Field>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-3 text-base font-semibold">{t("what")}</legend>
        {packages.length ? (
          <Field
            id="spa-bp-package"
            label={t("package")}
            hint={t("packageHint")}
            optionalLabel={t("optional")}
          >
            <Select
              name="packageId"
              value={packageId}
              onChange={(e) => choosePackage(e.target.value)}
            >
              <option value="">{t("noPackage")}</option>
              {packages.map((p) => (
                <option key={p.id} value={p.id}>
                  {t("packageOption", { name: p.name, price: formatPence(p.pricePence) })}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <input type="hidden" name="packageId" value="" />
        )}

        <ol className="flex flex-col gap-4">
          {lines.map((l, i) => {
            const tr = byId.get(l.treatmentId);
            const couples = tr?.guests === 2;
            const noTherapist = tr ? !tr.needsTherapist : false;
            const roomChoices = couples ? rooms.filter((r) => r.capacity >= 2) : rooms;
            const id = `spa-bp-${l.key}`;
            return (
              <li
                key={l.key}
                className="border-border bg-surface-muted flex flex-col gap-4 rounded-2xl border p-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold">{t("lineN", { n: i + 1 })}</h3>
                  {lines.length > 1 && !pkg ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => remove(l.key)}
                      aria-label={t("removeLine", { n: i + 1 })}
                    >
                      <Trash2 aria-hidden />
                      {t("remove")}
                    </Button>
                  ) : null}
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <Field id={`${id}-tr`} label={t("treatment")}>
                    <Select
                      name="lineTreatment"
                      required
                      value={l.treatmentId}
                      disabled={Boolean(pkg)}
                      onChange={(e) => update(l.key, { treatmentId: e.target.value })}
                    >
                      <option value="" disabled>
                        {t("choose")}
                      </option>
                      {treatments.map((x) => (
                        <option key={x.id} value={x.id}>
                          {t(
                            x.guests === 2
                              ? "treatmentCouples"
                              : x.needsTherapist
                                ? "treatmentOption"
                                : "treatmentSession",
                            { name: x.name, minutes: x.minutes, price: formatPence(x.pricePence) },
                          )}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  {pkg ? <input type="hidden" name="lineTreatment" value={l.treatmentId} /> : null}
                  <input type="hidden" name="lineGuests" value={couples ? "2" : "1"} />
                  <Field id={`${id}-start`} label={t("start")}>
                    <Input
                      name="lineStart"
                      type="time"
                      step={300}
                      required
                      value={l.start}
                      onChange={(e) => update(l.key, { start: e.target.value })}
                    />
                  </Field>
                  <Field
                    id={`${id}-guest`}
                    label={t("guestLabel")}
                    hint={t("guestLabelHint")}
                    optionalLabel={t("optional")}
                  >
                    <Input
                      name="lineGuest"
                      maxLength={40}
                      autoComplete="off"
                      value={l.guestLabel}
                      onChange={(e) => update(l.key, { guestLabel: e.target.value })}
                    />
                  </Field>
                  {noTherapist ? (
                    <>
                      <input type="hidden" name="lineTherapist" value="" />
                      <p className="text-muted-foreground text-sm sm:pt-8">
                        {t("noTherapistNeeded")}
                      </p>
                    </>
                  ) : (
                    <Field id={`${id}-th`} label={couples ? t("therapist1") : t("therapist")}>
                      <Select
                        name="lineTherapist"
                        required
                        value={l.therapistId}
                        onChange={(e) => update(l.key, { therapistId: e.target.value })}
                      >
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
                  )}
                  {couples ? (
                    <Field id={`${id}-th2`} label={t("therapist2")}>
                      <Select
                        name="lineTherapist2"
                        required
                        value={l.therapist2Id}
                        onChange={(e) => update(l.key, { therapist2Id: e.target.value })}
                      >
                        <option value="" disabled>
                          {t("choose")}
                        </option>
                        {therapists
                          .filter((p) => p.id !== l.therapistId)
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                      </Select>
                    </Field>
                  ) : (
                    <input type="hidden" name="lineTherapist2" value="" />
                  )}
                  <Field
                    id={`${id}-room`}
                    label={t("room")}
                    hint={couples ? t("roomCouplesHint") : undefined}
                  >
                    <Select
                      name="lineRoom"
                      required
                      value={l.roomId}
                      onChange={(e) => update(l.key, { roomId: e.target.value })}
                    >
                      <option value="" disabled>
                        {t("choose")}
                      </option>
                      {roomChoices.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.capacity > 1
                            ? t("roomPlaces", { name: r.name, places: r.capacity })
                            : r.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
              </li>
            );
          })}
        </ol>
        <div className="flex flex-wrap gap-2">
          {pkg ? (
            <Button
              type="button"
              size="md"
              variant="secondary"
              onClick={addGuest}
              disabled={lines.length + pkg.items.length > MAX_LINES}
            >
              <Plus aria-hidden />
              {t("addGuest")}
            </Button>
          ) : (
            <Button
              type="button"
              size="md"
              variant="secondary"
              onClick={addLine}
              disabled={lines.length >= MAX_LINES}
            >
              <Plus aria-hidden />
              {t("addLine")}
            </Button>
          )}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-3 text-base font-semibold">{t("payment")}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="spa-bp-payment" label={t("paymentLabel")} hint={t("paymentHint")}>
            <Select name="payment" value={payment} onChange={(e) => setPayment(e.target.value)}>
              <option value="unpaid">{t("payments.unpaid")}</option>
              <option value="desk">{t("payments.desk")}</option>
              <option value="room_charge">{t("payments.room_charge")}</option>
            </Select>
          </Field>
          <Field
            id="spa-bp-voucher"
            label={t("voucher")}
            hint={t("voucherHint")}
            optionalLabel={t("optional")}
          >
            <Input name="voucherCode" maxLength={12} autoComplete="off" className="uppercase" />
          </Field>
        </div>
        {canOverride ? (
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" name="voucherOverride" className="size-5" />
            {t("voucherOverride")}
          </label>
        ) : null}
        <Field
          id="spa-bp-notes"
          label={t("notes")}
          hint={t("notesHint")}
          optionalLabel={t("optional")}
        >
          <Textarea name="notes" maxLength={500} rows={3} />
        </Field>
      </fieldset>

      <p className="text-sm" aria-live="polite">
        <span className="font-semibold">{t("estimate", { total: formatPence(estimate) })}</span>{" "}
        <span className="text-muted-foreground">{t("estimateHint")}</span>
      </p>
      <SubmitButton size="md" className="self-start">
        {t("submit")}
      </SubmitButton>
    </ActionForm>
  );
}
