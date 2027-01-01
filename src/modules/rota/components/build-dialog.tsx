"use client";

import { useKeptForm } from "@/components/forms/use-kept-form";
import { useKeep } from "@/components/forms/use-keep";
import { useEffect, useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { CalendarSync, Copy, FileUp, LayoutTemplate, Repeat, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Select } from "@/components/ui/form-controls";
import type { ActionResult } from "@/core/action-result";
import { isoToLondonLocal } from "@/core/time";
import {
  previewImport,
  proposeFill,
  proposeTemplate,
  proposeWeek,
  type BuildProposal,
} from "../build-actions";
import { shiftDate, type BoardShift, type DraftOp } from "../draft";

type Source = "lastWeek" | "twoWeeksAgo" | "regular" | "fill" | "template" | "import";

const hhmm = (iso: string) => isoToLondonLocal(iso).slice(11, 16);
const PREVIEW_ROWS = 60;

/**
 * Builds the week from an earlier week, the regular schedules, a saved
 * template, suggestions for open shifts or a spreadsheet. Shows a preview first; "Add to the board"
 * turns it into unsaved changes (undone together), which are then reviewed
 * and saved as usual. Nothing is saved or published from here.
 */
export function BuildDialog({
  orgSlug,
  locationId,
  week,
  shifts,
  names,
  departments,
  days,
  templates,
  onAdd,
  onClose,
}: {
  orgSlug: string;
  locationId: string;
  week: string;
  /** The board's shifts now, including unsaved changes. */
  shifts: BoardShift[];
  names: Map<string, string>;
  departments: Map<string, string>;
  days: { date: string; label: string }[];
  /** Saved templates at this property. */
  templates: { id: string; name: string }[];
  onAdd: (op: DraftOp, count: number) => void;
  onClose: () => void;
}) {
  const t = useTranslations("rota.build");
  const keep = useKeep();
  const ref = useRef<HTMLDialogElement>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [built, setBuilt] = useState<BuildProposal | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const [pending, start] = useTransition();
  const {
    state: imported,
    formAction: importAction,
    pending: importing,
    formRef: importRef,
  } = useKeptForm<ActionResult>(previewImport, {});

  useEffect(() => {
    ref.current?.showModal();
  }, []);
  // The import preview comes from its form's action state; the others from run().
  const fromImport = source === "import" && !!imported.at;
  const error = fromImport
    ? imported.status === "error"
      ? (imported.message ?? t("failed"))
      : null
    : runError;
  const proposal = fromImport
    ? imported.status === "error"
      ? null
      : (imported.data as BuildProposal)
    : built;

  const assigned = shifts.filter((s) => s.membershipId);
  const busy = assigned.map((s) => ({
    membershipId: s.membershipId!,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    breakMinutes: s.breakMinutes,
  }));
  const open = shifts.filter((s) => !s.membershipId);

  const run = (s: Exclude<Source, "import">) => {
    setSource(s);
    setBuilt(null);
    setRunError(null);
    start(async () => {
      const r =
        s === "fill"
          ? await keep(
              () =>
                proposeFill({
                  orgSlug,
                  locationId,
                  week,
                  open: open.map((x) => ({
                    id: x.id,
                    startsAt: x.startsAt,
                    endsAt: x.endsAt,
                    breakMinutes: x.breakMinutes,
                  })),
                  busy,
                }),
              { repeatable: true },
            )
          : s === "template"
            ? await keep(
                () =>
                  proposeTemplate({
                    orgSlug,
                    locationId,
                    week,
                    templateId,
                    busy: busy.map(({ membershipId, startsAt, endsAt }) => ({
                      membershipId,
                      startsAt,
                      endsAt,
                    })),
                  }),
                { repeatable: true },
              )
            : await keep(
                () =>
                  proposeWeek({
                    orgSlug,
                    locationId,
                    week,
                    source: s,
                    busy: busy.map(({ membershipId, startsAt, endsAt }) => ({
                      membershipId,
                      startsAt,
                      endsAt,
                    })),
                  }),
                { repeatable: true },
              );
      if (r.status === "error") setRunError(r.message ?? t("failed"));
      else setBuilt(r.data as BuildProposal);
    });
  };

  const count = proposal ? proposal.adds.length + proposal.assigns.length : 0;
  const dayLabel = (d: string) => days.find((x) => x.date === d)?.label ?? d;
  const byId = new Map(shifts.map((s) => [s.id, s]));
  const rows = proposal
    ? [
        ...proposal.adds.map((s) => ({
          key: s.id,
          day: dayLabel(shiftDate(s)),
          time: `${hhmm(s.startsAt)}–${hhmm(s.endsAt)}`,
          who: s.membershipId ? (names.get(s.membershipId) ?? t("someone")) : t("open"),
          dept: s.departmentId ? (departments.get(s.departmentId) ?? "") : "",
        })),
        ...proposal.assigns.map((a) => {
          const s = byId.get(a.id);
          return {
            key: a.id,
            day: s ? dayLabel(shiftDate(s)) : "",
            time: s ? `${hhmm(s.startsAt)}–${hhmm(s.endsAt)}` : "",
            who: t("openTo", { name: names.get(a.membershipId) ?? t("someone") }),
            dept: s?.departmentId ? (departments.get(s.departmentId) ?? "") : "",
          };
        }),
      ]
    : [];

  const add = () => {
    if (!proposal || !count) return;
    onAdd(
      {
        kind: "batch",
        ops: [
          ...proposal.adds.map((shift) => ({ kind: "add" as const, shift })),
          ...proposal.assigns.map((a) => ({
            kind: "assign" as const,
            id: a.id,
            membershipId: a.membershipId,
          })),
        ],
      },
      count,
    );
  };

  const choices: {
    key: Exclude<Source, "import" | "template">;
    icon: React.ReactNode;
    disabled?: boolean;
  }[] = [
    { key: "lastWeek", icon: <Copy aria-hidden /> },
    { key: "twoWeeksAgo", icon: <Repeat aria-hidden /> },
    { key: "regular", icon: <CalendarSync aria-hidden /> },
    { key: "fill", icon: <Wand2 aria-hidden />, disabled: open.length === 0 },
  ];
  const busyNow = pending || importing;

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="build-title"
      className="bg-surface text-foreground border-border m-auto w-[min(44rem,calc(100vw-2rem))] rounded-lg border p-0 shadow-xl backdrop:bg-black/40"
    >
      <div className="flex max-h-[85vh] flex-col gap-4 overflow-y-auto p-5">
        <div>
          <h2 id="build-title" className="text-lg font-semibold">
            {t("title")}
          </h2>
          <p className="text-muted-foreground text-sm">{t("hint")}</p>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          {choices.map((c) => (
            <Button
              key={c.key}
              variant={source === c.key ? "primary" : "secondary"}
              size="sm"
              className="h-auto justify-start py-2 text-left whitespace-normal"
              disabled={busyNow || c.disabled}
              aria-pressed={source === c.key}
              onClick={() => run(c.key)}
            >
              {c.icon}
              <span className="flex flex-col">
                <span>{t(`source.${c.key}`)}</span>
                <span className="text-xs font-normal opacity-80">
                  {c.key === "fill"
                    ? t("source.fillHint", { count: open.length })
                    : t(`source.${c.key}Hint`)}
                </span>
              </span>
            </Button>
          ))}
        </div>

        <div className="border-border flex flex-col gap-2 rounded-md border p-3">
          <label htmlFor="build-template" className="flex items-center gap-2 text-sm font-semibold">
            <LayoutTemplate className="size-4" aria-hidden />
            {t("source.template")}
          </label>
          {templates.length ? (
            <>
              <p id="build-template-hint" className="text-muted-foreground text-xs">
                {t("source.templateHint")}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  id="build-template"
                  value={templateId}
                  onChange={(e) => setTemplateId(e.target.value)}
                  aria-describedby="build-template-hint"
                  className="w-auto min-w-48"
                >
                  {templates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name}
                    </option>
                  ))}
                </Select>
                <Button
                  size="sm"
                  variant={source === "template" ? "primary" : "secondary"}
                  disabled={busyNow || !templateId}
                  onClick={() => run("template")}
                >
                  {t("source.templatePreview")}
                </Button>
              </div>
            </>
          ) : (
            <p className="text-muted-foreground text-xs">{t("source.noTemplates")}</p>
          )}
        </div>

        <form
          ref={importRef}
          action={(fd) => {
            setSource("import");
            importAction(fd);
          }}
          className="border-border flex flex-col gap-2 rounded-md border p-3"
        >
          <input type="hidden" name="orgSlug" value={orgSlug} />
          <input type="hidden" name="locationId" value={locationId} />
          <input type="hidden" name="week" value={week} />
          <label htmlFor="build-file" className="flex items-center gap-2 text-sm font-semibold">
            <FileUp className="size-4" aria-hidden />
            {t("import.title")}
          </label>
          <p id="build-file-hint" className="text-muted-foreground text-xs">
            {t("import.hint")}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="build-file"
              name="file"
              type="file"
              required
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              aria-describedby="build-file-hint"
              className="text-sm"
            />
            <Button type="submit" size="sm" variant="secondary" disabled={busyNow}>
              {t("import.preview")}
            </Button>
          </div>
        </form>

        <div aria-live="polite" className="flex flex-col gap-3">
          {busyNow ? <p className="text-muted-foreground text-sm">{t("working")}</p> : null}
          {error ? <Alert tone="danger">{error}</Alert> : null}
          {proposal && !busyNow ? (
            <section className="flex flex-col gap-2" aria-labelledby="build-preview">
              <h3 id="build-preview" className="text-sm font-semibold">
                {count ? t("preview", { count }) : t("nothingFound")}
              </h3>
              {rows.length ? (
                <div className="border-border max-h-72 overflow-y-auto rounded-md border">
                  <table className="w-full text-sm" aria-labelledby="build-preview">
                    <thead className="bg-surface-muted sticky top-0 text-left text-xs">
                      <tr>
                        <th scope="col" className="px-2 py-1.5">
                          {t("col.day")}
                        </th>
                        <th scope="col" className="px-2 py-1.5">
                          {t("col.time")}
                        </th>
                        <th scope="col" className="px-2 py-1.5">
                          {t("col.who")}
                        </th>
                        <th scope="col" className="px-2 py-1.5">
                          {t("col.department")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.slice(0, PREVIEW_ROWS).map((r) => (
                        <tr key={r.key} className="border-border border-t">
                          <td className="px-2 py-1">{r.day}</td>
                          <td className="px-2 py-1 tabular-nums">{r.time}</td>
                          <td className="px-2 py-1">{r.who}</td>
                          <td className="px-2 py-1">{r.dept}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {rows.length > PREVIEW_ROWS ? (
                    <p className="text-muted-foreground p-2 text-xs">
                      {t("more", { count: rows.length - PREVIEW_ROWS })}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {proposal.skipped.length ? (
                <Alert tone="warning" title={t("skippedTitle")}>
                  <ul className="flex flex-col gap-0.5 text-xs">
                    {proposal.skipped.slice(0, 50).map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </Alert>
              ) : null}
              {count ? <p className="text-muted-foreground text-xs">{t("afterAdd")}</p> : null}
            </section>
          ) : null}
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={() => ref.current?.close()}>
            {t("cancel")}
          </Button>
          <Button size="sm" disabled={!count || busyNow} onClick={add}>
            {t("add", { count })}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
