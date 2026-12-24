"use client";

// Several separate bookings of one session (a thermal suite, a class) at one time. All are saved
// or none; the database checks the places left, so the total here is a guide, not a promise.
import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, Trash2 } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import type { ActionResult } from "@/core/action-result";
import { cn } from "@/lib/utils";
import { PAYMENTS } from "../booking";
import { bookManyAction } from "../diary-actions";
import {
  guestTotal,
  isPayment,
  MAX_GUESTS_EACH,
  MAX_MANY_BOOKINGS,
  roomsFor,
  type FormRoom,
  type Payment,
  type ThermalTreatment,
} from "../diary-schemas";

export type ThermalFormProps = {
  orgSlug: string;
  locationId: string;
  /** The day shown in the diary, "YYYY-MM-DD". */
  date: string;
  /** Treatments in use; only those that need no therapist are offered. */
  treatments: ThermalTreatment[];
  /** Rooms in use at this property (not archived). */
  rooms: (FormRoom & { capacity: number })[];
  /** spa.manage: links to Spa set-up to change the room's places or add a session. */
  canManage: boolean;
  /** Filled in when the form opens from a room or a time in the diary. `start` is "HH:MM". */
  prefill?: { treatmentId?: string; roomId?: string; start?: string };
  /** After the bookings are saved, e.g. to close a dialog. */
  onSuccess?: () => void;
};

/** The row a refusal is about, by its place when it was sent. */
const refusedRow = (r: ActionResult) =>
  r.status === "error" ? (r.data as { row?: number } | undefined)?.row : undefined;

type Row = { key: number; name: string; guests: string; payment: Payment; stay: string };
const blank = (key: number): Row => ({ key, name: "", guests: "1", payment: "unpaid", stay: "" });
const linkClass = "text-accent-text inline-flex min-h-11 items-center font-semibold underline";

/** How one booking is paid, in the booking form's own words; a room charge needs the room or stay. */
export function RowPayment({
  id,
  payment,
  stay,
  onChange,
}: Pick<Row, "payment" | "stay"> & {
  id: (field: string) => string;
  onChange: (patch: Partial<Row>) => void;
}) {
  const t = useTranslations("spa.diaryForms.thermal");
  const tp = useTranslations("spa.bookings.panel");
  const charged = payment === "room_charge";
  return (
    <>
      <Field id={id("payment")} label={tp("paymentLabel")}>
        <Select
          name="payment"
          value={payment}
          onChange={(e) => isPayment(e.target.value) && onChange({ payment: e.target.value })}
        >
          {PAYMENTS.map((p) => (
            <option key={p} value={p}>
              {tp(`payments.${p}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        id={id("stay")}
        label={t("stayRef")}
        hint={charged ? tp("stayRefHint") : undefined}
        optionalLabel={charged ? undefined : t("optional")}
      >
        <Input
          name="stayRef"
          required={charged}
          maxLength={20}
          autoComplete="off"
          value={stay}
          onChange={(e) => onChange({ stay: e.target.value })}
        />
      </Field>
    </>
  );
}

export function ThermalForm({
  orgSlug,
  locationId,
  date,
  treatments,
  rooms,
  canManage,
  prefill,
  onSuccess,
}: ThermalFormProps) {
  const t = useTranslations("spa.diaryForms.thermal");
  const tp = useTranslations("spa.bookings.panel");
  const uid = useId();
  const sessions = treatments.filter((tr) => !tr.needsTherapist);
  /** The only room it can be, or the one already chosen when it still fits. */
  const roomFor = (treatmentId: string, current: string) => {
    const fit = roomsFor(
      sessions.find((s) => s.id === treatmentId),
      rooms,
    );
    if (fit.some((r) => r.id === current)) return current;
    return fit.length === 1 ? fit[0].id : "";
  };
  const [treatmentId, setTreatmentId] = useState(() => {
    if (sessions.some((s) => s.id === prefill?.treatmentId)) return prefill?.treatmentId ?? "";
    const here = prefill?.roomId
      ? sessions.filter((s) => roomsFor(s, rooms).some((r) => r.id === prefill.roomId))
      : sessions;
    return here.length === 1 ? here[0].id : "";
  });
  const [roomId, setRoomId] = useState(() => roomFor(treatmentId, prefill?.roomId ?? ""));
  const [when, setWhen] = useState({ date, start: prefill?.start ?? "" });
  const [rows, setRows] = useState<Row[]>([blank(0)]);
  /** Key of the row the last save was refused for; cleared when that row changes. */
  const [wrong, setWrong] = useState<number | null>(null);
  const nextKey = useRef(1);
  /** The row just added: its name field takes the focus. */
  const focusRow = useRef<number | null>(null);
  useEffect(() => {
    if (focusRow.current === null) return;
    document.getElementById(`${uid}-name-${focusRow.current}`)?.focus();
    focusRow.current = null;
  }, [rows, uid]);

  const update = (key: number, patch: Partial<Row>) => {
    if (key === wrong) setWrong(null);
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  const save = async (prev: ActionResult, fd: FormData) => {
    setWrong(null);
    const result = await bookManyAction(prev, fd);
    const n = refusedRow(result);
    if (n) setWrong(rows[n - 1]?.key ?? null);
    return result;
  };
  const add = () => {
    const key = nextKey.current++;
    focusRow.current = key;
    setRows((rs) => [...rs, blank(key)]);
  };
  const remove = (key: number) => {
    setRows((rs) => rs.filter((r) => r.key !== key));
    document.getElementById(`${uid}-add`)?.focus();
  };
  const saved = () => {
    setRows([blank(nextKey.current++)]);
    onSuccess?.();
  };

  const setup = `/app/${orgSlug}/spa`;
  if (!sessions.length || !rooms.length)
    return (
      <div className="flex flex-col gap-2 text-sm">
        <p>{t(sessions.length ? "noRooms" : "noSessions")}</p>
        {canManage ? (
          <Link
            className={linkClass}
            href={sessions.length ? `${setup}/setup?tab=rooms#spa-rooms` : `${setup}/treatments`}
          >
            {t(sessions.length ? "openSetup" : "openTreatments")}
          </Link>
        ) : null}
      </div>
    );

  const choices = roomsFor(
    sessions.find((s) => s.id === treatmentId),
    rooms,
  );
  const room = choices.find((r) => r.id === roomId);
  const total = guestTotal(rows);
  const over = Boolean(room && total > room.capacity);

  return (
    <ActionForm action={save} onSuccess={saved}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${uid}-treatment`} label={t("treatment")} hint={t("treatmentHint")}>
          <Select
            name="treatmentId"
            required
            value={treatmentId}
            onChange={(e) => {
              setTreatmentId(e.target.value);
              setRoomId(roomFor(e.target.value, roomId));
            }}
          >
            <option value="" disabled>
              {t("choose")}
            </option>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {t("treatmentOption", { name: s.name, minutes: s.minutes })}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${uid}-room`} label={t("room")}>
          <Select
            name="roomId"
            required
            value={room ? roomId : ""}
            onChange={(e) => setRoomId(e.target.value)}
          >
            <option value="" disabled>
              {t("choose")}
            </option>
            {choices.map((r) => (
              <option key={r.id} value={r.id}>
                {t("roomOption", { name: r.name, places: r.capacity })}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${uid}-date`} label={t("date")}>
          <Input
            name="date"
            type="date"
            required
            value={when.date}
            onChange={(e) => setWhen({ ...when, date: e.target.value })}
          />
        </Field>
        <Field id={`${uid}-start`} label={t("start")}>
          <Input
            name="start"
            type="time"
            step={300}
            required
            value={when.start}
            onChange={(e) => setWhen({ ...when, start: e.target.value })}
          />
        </Field>
      </div>
      {room?.capacity === 1 ? (
        <Alert tone="warning" title={t("oneTitle", { room: room.name })}>
          <p>{t(canManage ? "oneManage" : "oneAsk")}</p>
          {canManage ? (
            <Link className={linkClass} href={`${setup}/setup?tab=rooms#spa-rooms`}>
              {t("openSetup")}
            </Link>
          ) : null}
        </Alert>
      ) : null}

      <ol className="flex flex-col gap-3" aria-label={t("rows")}>
        {rows.map((r, i) => {
          const id = (field: string) => `${uid}-${field}-${r.key}`;
          return (
            <li
              key={r.key}
              className={cn(
                "bg-surface-muted rounded-2xl border p-4",
                r.key === wrong ? "border-danger" : "border-border",
              )}
            >
              <fieldset
                className="flex min-w-0 flex-col gap-3"
                aria-describedby={r.key === wrong ? id("wrong") : undefined}
              >
                <legend className="sr-only">{t("rowN", { n: i + 1 })}</legend>
                <div className="flex min-h-11 items-center justify-between gap-3">
                  <p aria-hidden className="text-sm font-semibold">
                    {t("rowN", { n: i + 1 })}
                  </p>
                  {rows.length > 1 ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={t("removeN", { n: i + 1 })}
                      onClick={() => remove(r.key)}
                    >
                      <Trash2 aria-hidden />
                      {t("remove")}
                    </Button>
                  ) : null}
                </div>
                {r.key === wrong ? (
                  <p id={id("wrong")} className="text-danger text-sm font-semibold">
                    {t("checkRow")}
                  </p>
                ) : null}
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id={id("name")} label={t("guestName")}>
                    <Input
                      name="guestName"
                      required
                      maxLength={80}
                      autoComplete="off"
                      value={r.name}
                      onChange={(e) => update(r.key, { name: e.target.value })}
                    />
                  </Field>
                  <Field id={id("guests")} label={t("guests")}>
                    <Input
                      name="guests"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={MAX_GUESTS_EACH}
                      required
                      value={r.guests}
                      onChange={(e) => update(r.key, { guests: e.target.value })}
                    />
                  </Field>
                  <RowPayment
                    id={id}
                    payment={r.payment}
                    stay={r.stay}
                    onChange={(patch) => update(r.key, patch)}
                  />
                </div>
              </fieldset>
            </li>
          );
        })}
      </ol>
      <Button
        id={`${uid}-add`}
        type="button"
        size="md"
        variant="secondary"
        className="self-start"
        disabled={rows.length >= MAX_MANY_BOOKINGS}
        onClick={add}
      >
        <Plus aria-hidden />
        {t("add")}
      </Button>
      <p role="status" className={cn("text-sm", over && "text-danger font-semibold")}>
        {room
          ? t(over ? "totalOver" : "totalOf", { guests: total, places: room.capacity })
          : t("total", { guests: total })}
      </p>
      <p className="text-muted-foreground text-sm">
        {t("allOrNone")} {tp("paymentHint")}
      </p>
      <SubmitButton size="md" className="self-start">
        {t("submit", { count: rows.length })}
      </SubmitButton>
    </ActionForm>
  );
}
