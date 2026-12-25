"use client";

// Block time in the diary for rooms and therapists, change one block, and take it away again. The database
// refuses a block over bookings; only then does a separate "Block anyway" appear, and any change
// to the form takes it away, so it always answers the question just asked.
import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Check } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import type { ActionResult } from "@/core/action-result";
import { formatLongDate, isoToLondonLocal } from "@/core/time";
import type { DiaryBlock } from "../diary";
import { blockTimeAction, editBlockAction, unblockTimeAction } from "../diary-actions";
import {
  blockEndDate,
  blockSeen,
  MAX_BLOCK_REASON,
  toggleAll,
  type FormRoom,
} from "../diary-schemas";

export type BlockFormProps = {
  orgSlug: string;
  locationId: string;
  /** The day shown in the diary, "YYYY-MM-DD". */
  date: string;
  /** Rooms in use at this property (not archived). */
  rooms: FormRoom[];
  therapists: { id: string; name: string }[];
  /** Filled in when the form opens from a column or a time in the diary. Times are "HH:MM". */
  prefill?: {
    roomIds?: string[];
    therapistIds?: string[];
    from?: string;
    to?: string;
    nextDay?: boolean;
  };
  /** The block to change, as the diary shows it. A block is one room or one therapist. */
  edit?: DiaryBlock;
  /** After the block is saved, e.g. to close a dialog. */
  onSuccess?: () => void;
  /** The block is not as this screen shows it: read the diary again. */
  onStale?: () => void;
};

const refusedFor = (r: ActionResult, why: "overlap" | "stale") =>
  r.status === "error" && Boolean((r.data as Record<string, boolean> | undefined)?.[why]);

/**
 * The form's own values for a block: the day it starts on, whichever day it was opened from. An end
 * at midnight needs no tick, as in a new block.
 */
function valuesOf(b: DiaryBlock) {
  const [date, from] = isoToLondonLocal(b.starts_at).split("T");
  const [endDate, to] = isoToLondonLocal(b.ends_at).split("T");
  return { date, from, to, nextDay: endDate > date && to !== "00:00" };
}
const inWords = (date: string) => formatLongDate(new Date(`${date}T12:00:00Z`));

export function BlockForm({
  orgSlug,
  locationId,
  date,
  rooms,
  therapists,
  prefill,
  edit,
  onSuccess,
  onStale,
}: BlockFormProps) {
  const t = useTranslations("spa.diaryForms.block");
  const te = useTranslations("spa.diaryForms.edit");
  const tp = useTranslations("spa.diaryForms.errors");
  const uid = useId();
  const [roomIds, setRoomIds] = useState<string[]>(prefill?.roomIds ?? []);
  const [therapistIds, setTherapistIds] = useState<string[]>(prefill?.therapistIds ?? []);
  const [target, setTarget] = useState(
    edit?.room_id ? `room:${edit.room_id}` : `therapist:${edit?.therapist_id}`,
  );
  const [when, setWhen] = useState(
    edit
      ? () => valuesOf(edit)
      : {
          date,
          from: prefill?.from ?? "",
          to: prefill?.to ?? "",
          nextDay: prefill?.nextDay ?? false,
        },
  );
  const [reason, setReason] = useState(edit?.reason ?? "");
  /** The database's words when bookings are in the way; null once anything changes. */
  const [overlap, setOverlap] = useState<string | null>(null);

  const change = (fn: () => void) => {
    setOverlap(null);
    fn();
  };
  const groups = (["treatment", "thermal"] as const)
    .map((kind) => ({ kind, ids: rooms.filter((r) => r.kind === kind).map((r) => r.id) }))
    .filter((g) => g.ids.length > 0);
  const save = async (prev: ActionResult, fd: FormData): Promise<ActionResult> => {
    const result = await (edit ? editBlockAction : blockTimeAction)(prev, fd);
    if (refusedFor(result, "stale")) onStale?.();
    const over = refusedFor(result, "overlap") ? (result.message ?? null) : null;
    setOverlap(over);
    // Asked beside "Block anyway" below, so it is not said above the fields as well.
    return over ? { status: "error" } : result;
  };
  const saved = () => {
    if (!edit) {
      setRoomIds([]);
      setTherapistIds([]);
      setReason("");
    }
    onSuccess?.();
  };
  const endDate = when.date && when.to ? blockEndDate(when.date, when.to, when.nextDay) : when.date;
  const span =
    !when.date || !when.from || !when.to
      ? null
      : endDate > when.date && when.to > when.from
        ? tp("tooLong")
        : endDate > when.date
          ? t("span", {
              start: inWords(when.date),
              from: when.from,
              end: inWords(endDate),
              to: when.to,
            })
          : when.to <= when.from
            ? tp("endBeforeStart")
            : null;

  const choice = (kind: "room" | "therapist", item: { id: string; name: string }) => {
    const value = `${kind}:${item.id}`;
    return (
      <label key={value} className="flex min-h-11 items-center gap-2 text-sm">
        <input
          data-controlled={target === value}
          type="radio"
          name="target"
          value={value}
          checked={target === value}
          onChange={() => change(() => setTarget(value))}
          className="size-5 shrink-0"
        />
        <span className="min-w-0 break-words">{item.name}</span>
      </label>
    );
  };
  const tick = (
    name: "rooms" | "therapists",
    item: { id: string; name: string },
    chosen: string[],
    set: (ids: string[]) => void,
  ) => (
    <label key={item.id} className="flex min-h-11 items-center gap-2 text-sm">
      <input
        data-controlled={chosen.includes(item.id)}
        type="checkbox"
        name={name}
        value={item.id}
        checked={chosen.includes(item.id)}
        onChange={() => change(() => set(toggleAll(chosen, [item.id])))}
        className="size-5 shrink-0"
      />
      <span className="min-w-0 break-words">{item.name}</span>
    </label>
  );

  return (
    <ActionForm action={save} onSuccess={saved}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      {edit ? (
        <>
          <input type="hidden" name="blockId" value={edit.id} />
          <input type="hidden" name="seen" value={JSON.stringify(blockSeen(edit))} />
          <fieldset className="flex min-w-0 flex-col gap-2">
            <legend className="mb-2 text-[13px] font-semibold">{te("targets")}</legend>
            <div className="grid gap-x-4 sm:grid-cols-2">
              {rooms.map((r) => choice("room", r))}
              {therapists.map((p) => choice("therapist", p))}
            </div>
          </fieldset>
        </>
      ) : null}

      {!edit && rooms.length ? (
        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className="mb-2 text-[13px] font-semibold">{t("rooms")}</legend>
          {groups.length ? (
            <div className="flex flex-wrap gap-2">
              {groups.map((g) => {
                const all = g.ids.every((id) => roomIds.includes(id));
                return (
                  <Button
                    key={g.kind}
                    type="button"
                    size="sm"
                    variant="secondary"
                    aria-pressed={all}
                    onClick={() => change(() => setRoomIds(toggleAll(roomIds, g.ids)))}
                  >
                    {all ? <Check aria-hidden /> : null}
                    {t(`quick.${g.kind}`)}
                  </Button>
                );
              })}
            </div>
          ) : null}
          <div className="grid gap-x-4 sm:grid-cols-2">
            {rooms.map((r) => tick("rooms", r, roomIds, setRoomIds))}
          </div>
        </fieldset>
      ) : null}
      {!edit && therapists.length ? (
        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className="mb-2 text-[13px] font-semibold">{t("therapists")}</legend>
          <div className="grid gap-x-4 sm:grid-cols-2">
            {therapists.map((p) => tick("therapists", p, therapistIds, setTherapistIds))}
          </div>
        </fieldset>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <Field id={`${uid}-date`} label={t("date")}>
          <Input
            name="date"
            type="date"
            required
            value={when.date}
            onChange={(e) => change(() => setWhen({ ...when, date: e.target.value }))}
          />
        </Field>
        <Field id={`${uid}-from`} label={t("from")}>
          <Input
            name="from"
            type="time"
            step={300}
            required
            value={when.from}
            onChange={(e) => change(() => setWhen({ ...when, from: e.target.value }))}
          />
        </Field>
        <Field id={`${uid}-to`} label={t("to")} hint={t("toHint")}>
          <Input
            name="to"
            type="time"
            step={300}
            required
            value={when.to}
            onChange={(e) => change(() => setWhen({ ...when, to: e.target.value }))}
          />
        </Field>
      </div>
      <div className="flex flex-col gap-1">
        <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
          <input
            data-controlled={when.nextDay}
            type="checkbox"
            name="nextDay"
            value="1"
            checked={when.nextDay}
            onChange={() => change(() => setWhen({ ...when, nextDay: !when.nextDay }))}
            className="size-5 shrink-0"
          />
          <span className="min-w-0 break-words">
            {when.date
              ? t("nextDayOn", { day: inWords(blockEndDate(when.date, "", true)) })
              : t("nextDay")}
          </span>
        </label>
        {/* Always in the page, so what appears in it is announced. */}
        <p aria-live="polite" className="text-muted-foreground text-sm empty:hidden">
          {span}
        </p>
      </div>
      <Field
        id={`${uid}-reason`}
        label={t("reason")}
        hint={t("reasonHint")}
        optionalLabel={t("optional")}
      >
        <Input
          name="reason"
          maxLength={MAX_BLOCK_REASON}
          autoComplete="off"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>

      {/* First submit button in the form, so Enter never means "Block anyway". */}
      <SubmitButton size="md" className="self-start">
        {edit ? te("submit") : t("submit")}
      </SubmitButton>
      {overlap ? (
        <div className="flex flex-col gap-3">
          <Alert tone="warning" title={overlap}>
            {t("anywayBody")}
          </Alert>
          <SubmitButton
            size="md"
            variant="destructive"
            className="self-start"
            name="force"
            value="1"
          >
            {t("anyway")}
          </SubmitButton>
        </div>
      ) : null}
    </ActionForm>
  );
}

export type UnblockButtonProps = {
  orgSlug: string;
  /** The block as the diary shows it. */
  block: DiaryBlock;
  /** What is blocked and when, in words: "Sauna, 14:00 to 15:00". Shown in the question. */
  label: string;
  onSuccess?: () => void;
  /** As in the block form. */
  onStale?: () => void;
};

/** Takes a block away: one press asks, the second does it. */
export function UnblockButton({ orgSlug, block, label, onSuccess, onStale }: UnblockButtonProps) {
  const t = useTranslations("spa.diaryForms.unblock");
  const [asking, setAsking] = useState(false);
  const uid = useId();
  // Keep the keyboard where the question is: on the safe answer, then back on the button.
  const moveFocus = useRef(false);
  useEffect(() => {
    if (moveFocus.current) document.getElementById(`${uid}-${asking ? "no" : "ask"}`)?.focus();
    moveFocus.current = false;
  }, [asking, uid]);
  const ask = (on: boolean) => {
    moveFocus.current = true;
    setAsking(on);
  };
  if (!asking)
    return (
      <Button
        id={`${uid}-ask`}
        type="button"
        size="md"
        variant="secondary"
        className="self-start"
        aria-label={t("askNamed", { label })}
        onClick={() => ask(true)}
      >
        {t("ask")}
      </Button>
    );
  const remove = async (prev: ActionResult, fd: FormData) => {
    const result = await unblockTimeAction(prev, fd);
    if (refusedFor(result, "stale")) onStale?.();
    return result;
  };
  return (
    <ActionForm action={remove} onSuccess={onSuccess}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="blockId" value={block.id} />
      <input type="hidden" name="seen" value={JSON.stringify(blockSeen(block))} />
      <p id={`${uid}-q`} className="text-sm">
        {t("question", { label })}
      </p>
      <div className="flex flex-wrap gap-2">
        <SubmitButton size="md" variant="destructive" aria-describedby={`${uid}-q`}>
          {t("yes")}
        </SubmitButton>
        <Button
          id={`${uid}-no`}
          type="button"
          size="md"
          variant="secondary"
          aria-describedby={`${uid}-q`}
          onClick={() => ask(false)}
        >
          {t("no")}
        </Button>
      </div>
    </ActionForm>
  );
}
