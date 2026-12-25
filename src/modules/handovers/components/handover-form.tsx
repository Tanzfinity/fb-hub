"use client";

import { useKeptForm } from "@/components/forms/use-kept-form";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/forms/submit-button";
import type { ActionResult } from "@/core/action-result";
import { createHandover } from "../actions";
import { HANDOVER_KINDS, SEVERITIES } from "../constants";

type Item = {
  key: string;
  kind: (typeof HANDOVER_KINDS)[number];
  severity: (typeof SEVERITIES)[number];
  body: string;
};
const SHIFTS = ["morning", "afternoon", "evening", "night"] as const;
let n = 0;
const key = () => `h${Date.now()}${n++}`;

export function HandoverForm({
  orgSlug,
  locations,
  departments,
  defaultLocationId,
}: {
  orgSlug: string;
  locations: { id: string; name: string }[];
  departments: { id: string; name: string; location_id: string | null }[];
  /** The property selected in the menu; the handover is for it unless changed. */
  defaultLocationId?: string;
}) {
  const t = useTranslations("handovers");
  const { state, formAction: action, formRef } = useKeptForm<ActionResult>(createHandover, {});
  const [locationId, setLocationId] = useState(
    locations.find((l) => l.id === defaultLocationId)?.id ?? locations[0]?.id ?? "",
  );
  const [departmentId, setDepartmentId] = useState("");
  const [shift, setShift] = useState(t(`shifts.${defaultShift()}`));
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<Item[]>([]);

  const deptOptions = departments.filter((d) => !d.location_id || d.location_id === locationId);
  const payload = JSON.stringify({
    locationId,
    departmentId: departmentId || null,
    shiftLabel: shift,
    notes,
    items: items
      .filter((i) => i.body.trim())
      .map(({ kind, severity, body }) => ({ kind, severity, body })),
  });

  return (
    <form ref={formRef} action={action} className="flex flex-col gap-6">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="payload" value={payload} />
      {state.status === "error" && state.message ? (
        <Alert tone="danger" key={state.at}>
          {state.message}
        </Alert>
      ) : null}

      <TintBox heading="h2" title={t("form.shiftTitle")} tone="peach">
        <BoxBody className="grid sm:grid-cols-2">
          <Field id="ho-location" label={t("form.location")}>
            <Select
              value={locationId}
              onChange={(e) => {
                setLocationId(e.target.value);
                setDepartmentId("");
              }}
              required
            >
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="ho-department" label={t("form.department")}>
            <Select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
              <option value="">{t("form.wholeSite")}</option>
              {deptOptions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex flex-col gap-2 sm:col-span-2">
            <Field id="ho-shift" label={t("form.shift")}>
              <Input
                value={shift}
                onChange={(e) => setShift(e.target.value)}
                maxLength={60}
                required
              />
            </Field>
            <div className="flex flex-wrap gap-2">
              {SHIFTS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setShift(t(`shifts.${s}`))}
                  aria-pressed={shift === t(`shifts.${s}`)}
                  className="border-input hover:bg-surface-muted aria-pressed:bg-tint aria-pressed:text-tint-foreground aria-pressed:border-primary focus-visible:outline-ring inline-flex min-h-11 items-center rounded-(--radius-button) border px-4 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 aria-pressed:font-bold"
                >
                  {t(`shifts.${s}`)}
                </button>
              ))}
            </div>
          </div>
          <div className="sm:col-span-2">
            <Field id="ho-notes" label={t("form.notes")} hint={t("form.notesHint")}>
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
            </Field>
          </div>
        </BoxBody>
      </TintBox>

      <TintBox
        heading="h2"
        title={t("form.itemsTitle")}
        count={items.length || undefined}
        tone="mauve"
        description={t("form.itemsDescription")}
      >
        {items.map((item) => (
          <div
            key={item.key}
            className="border-border grid gap-3 border-t px-5 py-4 sm:grid-cols-[10rem_9rem_1fr_auto] sm:items-end"
          >
            <Field id={`${item.key}-kind`} label={t("form.kind")}>
              <Select
                value={item.kind}
                onChange={(e) =>
                  setItems((l) =>
                    l.map((x) =>
                      x.key === item.key ? { ...x, kind: e.target.value as Item["kind"] } : x,
                    ),
                  )
                }
              >
                {HANDOVER_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(`kinds.${k}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id={`${item.key}-severity`} label={t("form.severity")}>
              <Select
                value={item.severity}
                onChange={(e) =>
                  setItems((l) =>
                    l.map((x) =>
                      x.key === item.key
                        ? { ...x, severity: e.target.value as Item["severity"] }
                        : x,
                    ),
                  )
                }
              >
                {SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {t(`severities.${s}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id={`${item.key}-body`} label={t("form.details")}>
              <Input
                value={item.body}
                maxLength={1000}
                onChange={(e) =>
                  setItems((l) =>
                    l.map((x) => (x.key === item.key ? { ...x, body: e.target.value } : x)),
                  )
                }
              />
            </Field>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setItems((l) => l.filter((x) => x.key !== item.key))}
            >
              {t("form.removeItem")}
            </Button>
          </div>
        ))}
        <BoxBody className="flex-row flex-wrap items-center gap-2">
          {HANDOVER_KINDS.map((k) => (
            <Button
              key={k}
              type="button"
              variant="secondary"
              onClick={() =>
                setItems((l) => [
                  ...l,
                  {
                    key: key(),
                    kind: k,
                    severity: k === "incident" ? "important" : "normal",
                    body: "",
                  },
                ])
              }
            >
              {t(`kinds.${k}`)}
            </Button>
          ))}
        </BoxBody>
      </TintBox>

      <SubmitButton className="self-start">{t("form.submit")}</SubmitButton>
    </form>
  );
}

function defaultShift(): (typeof SHIFTS)[number] {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      hour12: false,
      timeZone: "Europe/London",
    }).format(new Date()),
  );
  if (hour < 12) return "morning";
  if (hour < 17) return "afternoon";
  if (hour < 22) return "evening";
  return "night";
}
