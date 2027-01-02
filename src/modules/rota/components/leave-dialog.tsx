"use client";

import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useKeep } from "@/components/forms/use-keep";
import { Alert } from "@/components/ui/feedback";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { addDays, formatDate } from "@/core/time";
import { cn } from "@/lib/utils";
import { previewLeave, saveLeave, type LeavePreview } from "../leave-window-actions";
import { needsConfirm, type UnavailabilityWarning } from "../requests/logic";
import { londonParts } from "../working-time";

export type LeaveTypeOption = {
  id: string;
  name: string;
  systemKey: string | null;
  payType: "paid" | "unpaid" | "statutory";
  usesAllowance: boolean;
  reasonRequired: boolean;
  reasonPrompt: string | null;
};

type Person = { membershipId: string; name: string; role: string | null };
type Duration = "full" | "part" | "multi";
type Overlap = "keep" | "vacate" | "delete";

const hhmm = (iso: string) => {
  const m = londonParts(iso).minutes;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/**
 * Records leave from the rota in two steps. Step 1: who, when, the type and
 * how long. Step 2 (review and submit): the shifts it overlaps and what to do
 * with them, hours and team, the holiday balance, a reason where the type asks
 * for one, and whether it is approved or pending. Saving is immediate (not a
 * draft change); the leave can be deleted again from the rota.
 */
export function LeaveDialog({
  orgSlug,
  people,
  types,
  departments,
  initial,
  hasDraft,
  onClose,
  onSaved,
}: {
  orgSlug: string;
  people: Person[];
  types: LeaveTypeOption[];
  departments: { id: string; name: string }[];
  initial: { membershipId?: string; date: string };
  /** The board has unsaved changes (they stay as they are). */
  hasDraft: boolean;
  onClose: () => void;
  onSaved: (message: string | undefined) => void;
}) {
  const t = useTranslations("rota.leaveWindow");
  const keep = useKeep();
  const tw = useTranslations("rota.weekdays");
  const ref = useRef<HTMLDialogElement>(null);
  const ids = useId();
  const [step, setStep] = useState<1 | 2>(1);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [done, setDone] = useState<{ message?: string } | null>(null);

  const [who, setWho] = useState(initial.membershipId ?? "");
  const [from, setFrom] = useState(initial.date);
  const [typeId, setTypeId] = useState("");
  const [search, setSearch] = useState("");
  const [duration, setDuration] = useState<Duration>("full");
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("13:00");
  const [until, setUntil] = useState(addDays(initial.date, 1));

  const [preview, setPreview] = useState<LeavePreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [overlap, setOverlap] = useState<Overlap>("vacate");
  const [hours, setHours] = useState("");
  const [dept, setDept] = useState("");
  const [note, setNote] = useState("");
  const [asPending, setAsPending] = useState(false);

  useEffect(() => {
    ref.current?.showModal();
  }, []);
  // Close once the save's transition has finished, so the refresh is not lost.
  useEffect(() => {
    if (done && !pending) onSaved(done.message);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, pending]);

  const type = types.find((x) => x.id === typeId) ?? null;
  const person = people.find((p) => p.membershipId === who) ?? null;
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? types.filter((x) => x.name.toLowerCase().includes(q)) : types;
  }, [search, types]);
  const to = duration === "multi" ? until : from;
  const isSick = type?.systemKey === "sick";

  const when = () => ({
    orgSlug,
    membershipId: who,
    typeId,
    startsOn: from,
    endsOn: to,
    startTime: duration === "part" ? startTime : null,
    endTime: duration === "part" ? endTime : null,
  });

  const next = () => {
    setError(null);
    if (!who || !typeId || !from) return setError(t("errors.missing"));
    if (duration === "multi" && until <= from) return setError(t("errors.dates"));
    if (duration === "part" && endTime <= startTime) return setError(t("errors.times"));
    start(async () => {
      const r = await keep(() => previewLeave(when()), { repeatable: true });
      if (r.status !== "success" || !r.data) return setError(r.message || t("errors.generic"));
      const p = r.data as LeavePreview;
      setPreview(p);
      setConfirmed(false);
      setHours(String(p.hoursPerDay));
      setDept(p.departmentId ?? "");
      setOverlap(p.shifts.length ? "vacate" : "keep");
      setStep(2);
    });
  };

  const reasonMissing = !!type?.reasonRequired && note.trim().length === 0;
  const mustConfirm = !!preview && needsConfirm(preview.warnings);
  const confirmMissing = mustConfirm && !confirmed;
  const unavailableText = (u: UnavailabilityWarning) => {
    const dates =
      u.weekday !== null
        ? t("warnings.weekly", { day: tw(String(u.weekday)) })
        : u.startsOn && u.endsOn && u.startsOn !== u.endsOn
          ? `${formatDate(u.startsOn)} – ${formatDate(u.endsOn)}`
          : u.startsOn
            ? formatDate(u.startsOn)
            : "";
    const times = u.startTime && u.endTime ? `${u.startTime}–${u.endTime}` : t("warnings.allDay");
    return `${dates}, ${times}${u.note ? ` · “${u.note}”` : ""}${
      u.status === "approved" ? "" : ` · ${t("warnings.notDecided")}`
    }`;
  };
  const hoursNumber = Number(hours);
  const hoursOk = hours !== "" && hoursNumber > 0 && hoursNumber <= 24;

  const submit = () => {
    setError(null);
    if (reasonMissing) return setError(t("errors.reason"));
    if (!hoursOk) return setError(t("errors.hours"));
    if (confirmMissing) return setError(t("errors.confirm"));
    start(async () => {
      const r = await keep(() =>
        saveLeave({
          ...when(),
          hours: hoursNumber,
          note: isSick ? "" : note,
          departmentId: dept || null,
          pending: asPending,
          overlap: preview?.shifts.length ? overlap : "keep",
          confirmed,
        }),
      );
      if (r.status === "success") return setDone({ message: r.message });
      setError(r.message || t("errors.generic"));
    });
  };

  const deptName = (id: string | null) =>
    (id && departments.find((d) => d.id === id)?.name) || t("noTeam");
  const days = preview?.days ?? 1;
  const payable = type?.payType === "unpaid" ? 0 : hoursOk ? days * hoursNumber : 0;
  const dateLine =
    duration === "multi"
      ? `${formatDate(from)} – ${formatDate(until)}`
      : duration === "part"
        ? `${formatDate(from)} ${startTime}–${endTime}`
        : formatDate(from);
  // Rows for the table (one per day, capped so a long absence stays readable).
  const rows = useMemo(() => {
    const out: string[] = [];
    for (let d = from; d <= to && out.length < 14; d = addDays(d, 1)) out.push(d);
    return out;
  }, [from, to]);

  const radio = "accent-primary size-4 shrink-0";

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby={`${ids}-title`}
      className="bg-surface text-foreground border-border m-auto w-[min(40rem,calc(100vw-2rem))] rounded-lg border p-0 shadow-xl backdrop:bg-black/40"
    >
      <div className="flex max-h-[90vh] flex-col gap-4 overflow-y-auto p-5">
        <div className="flex flex-col gap-1">
          <p className="text-muted-foreground text-xs font-semibold">{t("stepOf", { n: step })}</p>
          <h2 id={`${ids}-title`} className="text-lg font-semibold">
            {step === 1 ? t("title") : t("reviewTitle")}
          </h2>
          {step === 2 && person && type ? (
            <p className="text-sm">
              <span className="font-semibold">{person.name}</span> · {type.name} · {dateLine}
            </p>
          ) : null}
        </div>
        {error ? <Alert tone="danger">{error}</Alert> : null}

        {step === 1 ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor={`${ids}-who`}>{t("who")}</Label>
                <Select
                  id={`${ids}-who`}
                  value={who}
                  required
                  onChange={(e) => setWho(e.target.value)}
                >
                  <option value="">{t("choosePerson")}</option>
                  {people.map((p) => (
                    <option key={p.membershipId} value={p.membershipId}>
                      {p.role ? `${p.name} (${p.role})` : p.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor={`${ids}-from`}>{t("start")}</Label>
                <Input
                  id={`${ids}-from`}
                  type="date"
                  required
                  value={from}
                  onChange={(e) => {
                    setFrom(e.target.value);
                    if (until <= e.target.value) setUntil(addDays(e.target.value, 1));
                  }}
                />
              </div>
            </div>

            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 text-sm font-medium">{t("type")}</legend>
              <Input
                type="search"
                aria-label={t("searchTypes")}
                placeholder={t("searchTypes")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <div className="border-border mt-1 max-h-56 overflow-y-auto rounded-md border">
                {shown.length === 0 ? (
                  <p className="text-muted-foreground p-3 text-sm">{t("noTypes")}</p>
                ) : (
                  shown.map((x) => (
                    <label
                      key={x.id}
                      className={cn(
                        "border-border flex cursor-pointer items-start gap-2 border-b px-3 py-2 text-sm last:border-b-0",
                        typeId === x.id && "bg-accent/10",
                      )}
                    >
                      <input
                        data-controlled={typeId === x.id}
                        type="radio"
                        name={`${ids}-type`}
                        className={cn(radio, "mt-0.5")}
                        checked={typeId === x.id}
                        onChange={() => setTypeId(x.id)}
                      />
                      <span className="flex flex-col">
                        <span className="font-medium">{x.name}</span>
                        {x.reasonPrompt ? (
                          <span className="text-muted-foreground text-xs">{x.reasonPrompt}</span>
                        ) : x.usesAllowance ? (
                          <span className="text-muted-foreground text-xs">
                            {t("usesAllowance")}
                          </span>
                        ) : null}
                      </span>
                    </label>
                  ))
                )}
              </div>
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">{t("duration")}</legend>
              <div className="flex flex-wrap gap-4">
                {(["full", "part", "multi"] as const).map((v) => (
                  <label key={v} className="flex items-center gap-2 text-sm">
                    <input
                      data-controlled={duration === v}
                      type="radio"
                      name={`${ids}-dur`}
                      className={radio}
                      checked={duration === v}
                      onChange={() => setDuration(v)}
                    />
                    {t(`durations.${v}`)}
                  </label>
                ))}
              </div>
              {duration === "part" ? (
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`${ids}-st`}>{t("from")}</Label>
                    <Input
                      id={`${ids}-st`}
                      type="time"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`${ids}-et`}>{t("to")}</Label>
                    <Input
                      id={`${ids}-et`}
                      type="time"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                    />
                  </div>
                </div>
              ) : null}
              {duration === "multi" ? (
                <div className="flex flex-col gap-1 sm:max-w-[50%]">
                  <Label htmlFor={`${ids}-until`}>{t("lastDay")}</Label>
                  <Input
                    id={`${ids}-until`}
                    type="date"
                    min={addDays(from, 1)}
                    value={until}
                    onChange={(e) => setUntil(e.target.value)}
                  />
                </div>
              ) : null}
            </fieldset>
            {hasDraft ? <p className="text-muted-foreground text-xs">{t("draftNote")}</p> : null}
          </>
        ) : null}

        {step === 2 && preview && type ? (
          <>
            {mustConfirm ? (
              <section className="flex flex-col gap-2">
                <Alert tone="warning" title={t("warnings.title")}>
                  <ul className="list-disc pl-5">
                    {preview.warnings.unavailability.map((u, i) => (
                      <li key={i}>{t("warnings.unavailable", { when: unavailableText(u) })}</li>
                    ))}
                    {preview.warnings.teamOff > 0 ? (
                      <li>{t("warnings.teamOff", { n: preview.warnings.teamOff })}</li>
                    ) : null}
                  </ul>
                </Alert>
                <label className="border-border flex min-h-11 items-start gap-2 rounded-md border p-3 text-sm">
                  <input
                    data-controlled={confirmed}
                    type="checkbox"
                    className="accent-primary mt-0.5 size-4"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  {t("warnings.confirm")}
                </label>
              </section>
            ) : null}
            {preview.shifts.length ? (
              <section className="flex flex-col gap-2">
                <Alert tone="warning" title={t("overlaps", { n: preview.shifts.length })}>
                  <ul className="list-disc pl-5">
                    {preview.shifts.map((s) => (
                      <li key={s.id}>
                        {formatDate(s.date)} · {hhmm(s.start)}–{hhmm(s.end)} ·{" "}
                        {deptName(s.departmentId)}
                      </li>
                    ))}
                  </ul>
                </Alert>
                <fieldset className="flex flex-col gap-1">
                  <legend className="mb-1 text-sm font-medium">{t("overlapQuestion")}</legend>
                  {(["keep", "vacate", "delete"] as const).map((v) => (
                    <label key={v} className="flex items-start gap-2 text-sm">
                      <input
                        data-controlled={overlap === v}
                        type="radio"
                        name={`${ids}-ov`}
                        className={cn(radio, "mt-0.5")}
                        checked={overlap === v}
                        onChange={() => setOverlap(v)}
                      />
                      <span>
                        <span className="font-medium">{t(`overlap.${v}`)}</span>
                        <span className="text-muted-foreground block text-xs">
                          {t(`overlapHint.${v}`)}
                        </span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              </section>
            ) : (
              <p className="text-muted-foreground text-sm">{t("noOverlaps")}</p>
            )}

            <section className="flex flex-col gap-2">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <Label htmlFor={`${ids}-h`}>{t("hoursPerDay")}</Label>
                  <Input
                    id={`${ids}-h`}
                    type="number"
                    inputMode="decimal"
                    min={0.25}
                    max={24}
                    step={0.25}
                    value={hours}
                    onChange={(e) => setHours(e.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor={`${ids}-d`}>{t("team")}</Label>
                  <Select id={`${ids}-d`} value={dept} onChange={(e) => setDept(e.target.value)}>
                    <option value="">{t("noTeam")}</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
              <div className="border-border overflow-x-auto rounded-md border">
                <table className="w-full text-sm">
                  <thead className="bg-surface-muted text-left">
                    <tr>
                      <th scope="col" className="p-2">
                        {t("table.date")}
                      </th>
                      <th scope="col" className="p-2 text-right">
                        {t("table.hours")}
                      </th>
                      <th scope="col" className="p-2">
                        {t("table.team")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((d) => (
                      <tr key={d} className="border-border border-t">
                        <td className="p-2">{formatDate(d)}</td>
                        <td className="p-2 text-right tabular-nums">
                          {hoursOk ? hoursNumber : "–"}
                        </td>
                        <td className="p-2">{deptName(dept || null)}</td>
                      </tr>
                    ))}
                    {days > rows.length ? (
                      <tr className="border-border border-t">
                        <td colSpan={3} className="text-muted-foreground p-2 text-xs">
                          {t("table.more", { n: days - rows.length })}
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                {preview.balance ? (
                  <>
                    <dt className="text-muted-foreground">{t("entitlement")}</dt>
                    <dd className="tabular-nums">
                      {t("balanceLine", {
                        entitlement: preview.balance.entitlement,
                        booked: preview.balance.booked,
                        pending: preview.balance.pending,
                      })}
                    </dd>
                    <dt className="text-muted-foreground">{t("after")}</dt>
                    <dd
                      className={cn(
                        "tabular-nums",
                        preview.balance.after < 0 && "text-danger font-semibold",
                      )}
                    >
                      {t("daysLeft", { n: preview.balance.after })}
                      {preview.balance.after < 0 ? ` · ${t("insufficient")}` : ""}
                    </dd>
                  </>
                ) : null}
                <dt className="text-muted-foreground">{t("payable")}</dt>
                <dd className="tabular-nums">
                  {type.payType === "unpaid"
                    ? t("unpaid")
                    : t("payableHours", { n: Math.round(payable * 100) / 100 })}
                </dd>
              </dl>
            </section>

            {isSick ? (
              <p className="text-muted-foreground text-xs">{t("sickNote")}</p>
            ) : (
              <div className="flex flex-col gap-1">
                <Label htmlFor={`${ids}-n`}>
                  {type.reasonRequired ? t("reasonRequired") : t("reason")}
                </Label>
                <Textarea
                  id={`${ids}-n`}
                  rows={3}
                  maxLength={300}
                  required={type.reasonRequired}
                  aria-describedby={`${ids}-nh`}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                <span id={`${ids}-nh`} className="text-muted-foreground text-xs">
                  {type.reasonPrompt ? `${type.reasonPrompt} ` : ""}
                  {t("reasonHint")}
                </span>
              </div>
            )}

            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 text-sm font-medium">{t("createAs")}</legend>
              {([false, true] as const).map((v) => (
                <label key={String(v)} className="flex items-center gap-2 text-sm">
                  <input
                    data-controlled={asPending === v}
                    type="radio"
                    name={`${ids}-as`}
                    className={radio}
                    checked={asPending === v}
                    onChange={() => setAsPending(v)}
                  />
                  {v ? t("asPending") : t("asApproved")}
                </label>
              ))}
            </fieldset>
          </>
        ) : null}

        <div className="flex flex-wrap justify-between gap-2">
          {step === 2 ? (
            <Button variant="secondary" onClick={() => setStep(1)} disabled={pending}>
              <ArrowLeft aria-hidden />
              {t("previous")}
            </Button>
          ) : (
            <span />
          )}
          <span className="flex gap-2">
            <Button variant="secondary" onClick={() => ref.current?.close()}>
              {t("cancel")}
            </Button>
            {step === 1 ? (
              <Button onClick={next} disabled={pending}>
                {t("next")}
                <ArrowRight aria-hidden />
              </Button>
            ) : (
              <Button
                onClick={submit}
                disabled={pending || reasonMissing || !hoursOk || confirmMissing}
              >
                <Check aria-hidden />
                {t("submit")}
              </Button>
            )}
          </span>
        </div>
      </div>
    </dialog>
  );
}
