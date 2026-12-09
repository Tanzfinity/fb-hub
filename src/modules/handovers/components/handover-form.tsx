"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
  const [state, action] = useActionState<ActionResult, FormData>(createHandover, {});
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
    <form action={action} className="flex flex-col gap-6">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="payload" value={payload} />
      {state.status === "error" && state.message ? (
        <Alert tone="danger" key={state.at}>
          {state.message}
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("form.shiftTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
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
                  className="bg-surface-muted text-foreground hover:bg-tint aria-pressed:bg-tint aria-pressed:text-tint-foreground focus-visible:outline-ring inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 sm:min-h-9"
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
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("form.itemsTitle")}</CardTitle>
          <CardDescription>{t("form.itemsDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {items.map((item) => (
            <div
              key={item.key}
              className="border-border bg-surface-muted grid gap-3 rounded-md border p-3 sm:grid-cols-[10rem_9rem_1fr_auto] sm:items-end"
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
                size="icon"
                aria-label={t("form.removeItem")}
                onClick={() => setItems((l) => l.filter((x) => x.key !== item.key))}
              >
                <Trash2 aria-hidden />
              </Button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            {HANDOVER_KINDS.map((k) => (
              <Button
                key={k}
                type="button"
                variant="secondary"
                size="sm"
                className="h-11 sm:h-9"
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
                <Plus aria-hidden />
                {t(`kinds.${k}`)}
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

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
