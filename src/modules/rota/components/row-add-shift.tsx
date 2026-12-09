"use client";

import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { insertChange, snapStart } from "../row-add";
import type { ServerOp } from "../draft";
import { ReviewDialog } from "./review-dialog";

const addHours = (hhmm: string, h: number) => {
  const mins = (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) + h * 60) % (24 * 60);
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
};

/**
 * Managers: click a person's row on the day timeline to add another shift for
 * them that day (a split shift). The click picks the start time; a small form
 * sets the times, break and department, and the usual checks run before saving.
 * A focusable "Add shift for …" button does the same from the keyboard.
 */
export function RowAddShift({
  orgSlug,
  locationId,
  week,
  day,
  dayLabel,
  membershipId,
  name,
  fromHour,
  toHour,
  departmentId,
  departments,
  requireDepartment,
  names,
  days,
}: {
  orgSlug: string;
  locationId: string;
  week: string;
  day: string;
  dayLabel: string;
  membershipId: string;
  name: string;
  fromHour: number;
  toHour: number;
  /** The department of their other shift that day, if any. */
  departmentId: string | null;
  departments: { id: string; name: string }[];
  requireDepartment: boolean;
  names: Record<string, string>;
  days: { date: string; label: string }[];
}) {
  const t = useTranslations("rota.view.rowAdd");
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const id = useId();
  const formRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState("17:00");
  const [end, setEnd] = useState("21:00");
  const [breakMinutes, setBreak] = useState(0);
  const [dept, setDept] = useState(departmentId ?? departments[0]?.id ?? "");
  const [changes, setChanges] = useState<ServerOp[] | null>(null);
  const nameMap = useMemo(() => new Map(Object.entries(names)), [names]);

  useEffect(() => {
    if (open) formRef.current?.showModal();
  }, [open]);

  const begin = (fraction: number) => {
    const s = snapStart(fraction, fromHour, Math.min(toHour, 24));
    setStart(s);
    setEnd(addHours(s, 4));
    setBreak(0);
    setDept(departmentId ?? departments[0]?.id ?? "");
    setOpen(true);
  };
  const close = () => {
    formRef.current?.close();
    setOpen(false);
  };

  return (
    <>
      {/* Mouse and touch: anywhere on the empty part of the row (bars sit on top). */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden
        className="hover:bg-accent/5 absolute inset-0 cursor-copy rounded-md"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          begin(r.width ? (e.clientX - r.left) / r.width : 0);
        }}
      />
      {/* Keyboard and screen readers. */}
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="sr-only min-h-11 focus:not-sr-only focus:absolute focus:top-0 focus:right-1 focus:z-10"
        onClick={() => begin(0.5)}
      >
        <Plus aria-hidden />
        {t("button", { name })}
      </Button>

      {open ? (
        <dialog
          ref={formRef}
          onClose={() => setOpen(false)}
          aria-labelledby={`${id}-title`}
          className="bg-surface text-foreground border-border m-auto w-[min(26rem,calc(100vw-2rem))] rounded-lg border p-0 shadow-xl backdrop:bg-black/40"
        >
          <form
            className="flex flex-col gap-3 p-5"
            onSubmit={(e) => {
              e.preventDefault();
              close();
              setChanges([
                insertChange({
                  ref: `new-row-${Date.now().toString(36)}`,
                  locationId,
                  membershipId,
                  day,
                  start,
                  end,
                  breakMinutes,
                  departmentId: dept || null,
                }),
              ]);
            }}
          >
            <h2 id={`${id}-title`} className="text-base font-semibold">
              {t("title", { name, day: dayLabel })}
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-start`}>{t("start")}</Label>
                <Input
                  id={`${id}-start`}
                  type="time"
                  step={300}
                  required
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-end`}>{t("end")}</Label>
                <Input
                  id={`${id}-end`}
                  type="time"
                  step={300}
                  required
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-break`}>{t("break")}</Label>
                <Input
                  id={`${id}-break`}
                  type="number"
                  min={0}
                  max={240}
                  step={5}
                  inputMode="numeric"
                  value={breakMinutes}
                  onChange={(e) => setBreak(Math.max(0, Number(e.target.value) || 0))}
                />
              </div>
              {departments.length ? (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${id}-dept`}>{t("department")}</Label>
                  <Select
                    id={`${id}-dept`}
                    value={dept}
                    required={requireDepartment}
                    onChange={(e) => setDept(e.target.value)}
                  >
                    {requireDepartment ? null : <option value="">{t("noDepartment")}</option>}
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </Select>
                </div>
              ) : null}
            </div>
            {end <= start ? (
              <p className="text-muted-foreground text-xs">{t("overnight")}</p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={close}>
                {t("cancel")}
              </Button>
              <Button type="submit">{t("check")}</Button>
            </div>
          </form>
        </dialog>
      ) : null}

      {changes ? (
        <ReviewDialog
          orgSlug={orgSlug}
          locationId={locationId}
          week={week}
          mode="save"
          changes={changes}
          summary={{
            added: 1,
            changed: 0,
            removed: 0,
            daysOff: 0,
            leave: 0,
            publishedTouched: 0,
          }}
          names={nameMap}
          days={days}
          onClose={() => setChanges(null)}
          onDone={() => {
            setChanges(null);
            startRefresh(() => router.refresh());
          }}
        />
      ) : null}
    </>
  );
}
