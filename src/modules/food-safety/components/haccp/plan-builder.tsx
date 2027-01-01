"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useNotice } from "@/components/forms/notices";
import { useKeep } from "@/components/forms/use-keep";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { moveStep, validateDraft, type DraftError } from "../../haccp/draft";
import { publishVersion, saveDraft } from "../../haccp/actions";
import type {
  CcpLinkType,
  HaccpCcp,
  HaccpDraft,
  HaccpGuide,
  HaccpStep,
  HazardType,
  LimitUnit,
} from "../../haccp/template";

const HAZARD_TYPES: HazardType[] = ["microbiological", "chemical", "physical", "allergen"];
const GUIDES: HaccpGuide[] = ["sfbb", "safe_catering", "cooksafe", "none"];
const UNITS: LimitUnit[] = ["°C", "minutes", "hours", "pH", "other"];

const EMPTY_CCP: HaccpCcp = {
  critical_limit: "",
  limit_value: null,
  limit_unit: null,
  monitoring: "",
  frequency: "",
  responsible: "",
  corrective_action: "",
  verification: "",
  links: [],
};

type Target = { id: string; name: string };

/** The steps with something to fix, by their place in the plan. */
const errorSteps = (errors: DraftError[]) => [
  ...new Set(
    errors.flatMap((e) => {
      const at = /^steps\.(\d+)\./.exec(e.path);
      return at ? [Number(at[1])] : [];
    }),
  ),
];

/**
 * The HACCP draft builder: scope, prerequisites and the process steps, each with its hazards
 * and, where it is a critical control point, the limit, monitoring, corrective action and the
 * records that prove it. Steps move with up and down buttons (keyboard accessible, no drag).
 * Each step is a row that opens; what is typed lives in the draft above the rows, so opening,
 * closing or moving one never loses it. Saving keeps an unfinished plan; publishing checks every CCP and signs it as the publisher.
 */
export function PlanBuilder({
  orgSlug,
  planId,
  versionId,
  savedAt,
  initial,
  equipment,
  cleaningTasks,
  publisherName,
  defaultReviewDate,
  minReviewDate,
  planHref,
}: {
  orgSlug: string;
  planId: string;
  versionId: string;
  /** When the draft was last saved, as this page showed it. */
  savedAt: string;
  initial: HaccpDraft;
  equipment: Target[];
  cleaningTasks: Target[];
  publisherName: string;
  defaultReviewDate: string;
  minReviewDate: string;
  planHref: string;
}) {
  const t = useTranslations("foodSafety.haccp");
  const keep = useKeep();
  const tf = useTranslations("foodSafety");
  const router = useRouter();
  const notice = useNotice();
  const [draft, setDraft] = useState<HaccpDraft>(initial);
  // One steady key per step, in the order of the steps, so an open row stays open when it moves.
  const [rows, setRows] = useState(() => initial.steps.map((_, i) => ({ key: i, isNew: false })));
  // Moves on only with this builder's own saves, not when the page is refreshed underneath.
  const seen = useRef(savedAt);
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<DraftError[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [reviewDate, setReviewDate] = useState(defaultReviewDate);
  const [pending, startTransition] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [dirty]);

  const errorAt = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of errors) if (!map.has(e.path)) map.set(e.path, tf(e.key));
    return map;
  }, [errors, tf]);

  const update = (next: HaccpDraft) => {
    setDraft(next);
    setDirty(true);
  };
  const updateStep = (i: number, patch: Partial<HaccpStep>) =>
    update({ ...draft, steps: draft.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const updateCcp = (i: number, patch: Partial<HaccpCcp>) => {
    const ccp = draft.steps[i].ccp;
    if (ccp) updateStep(i, { ccp: { ...ccp, ...patch } });
  };
  const toggleLink = (i: number, type: CcpLinkType, id: string | null, on: boolean) => {
    const ccp = draft.steps[i].ccp;
    if (!ccp) return;
    const rest = ccp.links.filter((l) => !(l.type === type && l.id === id));
    updateCcp(i, { links: on ? [...rest, { type, id }] : rest });
  };

  function save() {
    setMessage(null);
    startTransition(async () => {
      const result = await keep(() => saveDraft({ orgSlug, versionId, seen: seen.current, draft }));
      if (result.seen) seen.current = result.seen;
      if (result.status === "success") {
        setDirty(false);
        setErrors([]);
        if (notice && result.message) notice(result.message);
        router.refresh();
      } else setMessage(result.message ?? null);
    });
  }

  function askPublish() {
    setMessage(null);
    const check = validateDraft(draft);
    if (!check.ok) {
      setErrors(check.errors);
      setMessage(t("errors.fixFirst", { count: check.errors.length }));
      for (const i of errorSteps(check.errors)) {
        const row = document.getElementById(rowId(rows[i].key));
        if (row instanceof HTMLDetailsElement) row.open = true;
      }
      return;
    }
    setErrors([]);
    dialog.current?.showModal();
  }

  function publish() {
    startTransition(async () => {
      const result = await keep(() =>
        publishVersion({
          orgSlug,
          versionId,
          seen: seen.current,
          draft,
          reviewDueOn: reviewDate,
        }),
      );
      if (result.seen) seen.current = result.seen;
      dialog.current?.close();
      if (result.status === "success") {
        setDirty(false);
        if (notice && result.message) notice(result.message);
        router.push(planHref);
      } else setMessage(result.message ?? null);
    });
  }

  const move = (from: number, to: number) => {
    const next = [...rows];
    next.splice(to, 0, ...next.splice(from, 1));
    setRows(next);
    update(moveStep(draft, from, to));
  };
  const rowId = (key: number) => `haccp-${planId}-row-${key}`;
  const wrong = new Set(errorSteps(errors));
  const id = (path: string) => `haccp-${planId}-${path.replace(/\./g, "-")}`;
  const textField = (
    path: string,
    label: string,
    value: string,
    onChange: (v: string) => void,
    opts: { multiline?: boolean; max: number; hint?: string; optional?: boolean },
  ) => (
    <Field
      id={id(path)}
      label={label}
      hint={opts.hint}
      error={errorAt.get(path)}
      optionalLabel={opts.optional ? tf("optional") : undefined}
    >
      {opts.multiline ? (
        <Textarea
          value={value}
          maxLength={opts.max}
          className="min-h-20"
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <Input value={value} maxLength={opts.max} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  );

  return (
    <div className="flex flex-col gap-6">
      <Alert tone="info">{t("templateNote")}</Alert>
      {message ? <Alert tone="danger">{message}</Alert> : null}

      <TintBox heading="h2" tone="peach" title={t("builder.scopeHeading")}>
        <BoxBody>
          {textField(
            "scope",
            t("builder.scope"),
            draft.scope,
            (v) => update({ ...draft, scope: v }),
            {
              multiline: true,
              max: 2000,
              hint: t("builder.scopeHint"),
            },
          )}
          <Field id={id("guide")} label={t("builder.guide")}>
            <Select
              value={draft.guide}
              onChange={(e) => update({ ...draft, guide: e.target.value as HaccpGuide })}
            >
              {GUIDES.map((g) => (
                <option key={g} value={g}>
                  {t(`guides.${g}`)}
                </option>
              ))}
            </Select>
          </Field>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">{t("builder.prerequisites")}</legend>
            {(["cleaning", "training", "equipment"] as const).map((k) => (
              <label key={k} className="flex min-h-11 items-center gap-3 text-sm">
                <input
                  data-controlled={draft.prerequisites[k]}
                  type="checkbox"
                  className="accent-primary size-5"
                  checked={draft.prerequisites[k]}
                  onChange={(e) =>
                    update({
                      ...draft,
                      prerequisites: { ...draft.prerequisites, [k]: e.target.checked },
                    })
                  }
                />
                {t(`builder.prereq.${k}`)}
              </label>
            ))}
            {textField(
              "prerequisites.pest_control",
              t("builder.prereq.pestControl"),
              draft.prerequisites.pest_control,
              (v) =>
                update({ ...draft, prerequisites: { ...draft.prerequisites, pest_control: v } }),
              { max: 300, optional: true, hint: t("builder.prereq.pestControlHint") },
            )}
          </fieldset>
        </BoxBody>
      </TintBox>

      <TintBox
        heading="h2"
        tone="mauve"
        title={t("builder.stepsHeading")}
        count={draft.steps.length}
      >
        {errorAt.get("steps") ? (
          <BoxBody>
            <Alert tone="danger">{errorAt.get("steps")}</Alert>
          </BoxBody>
        ) : null}
        <OpenRows className="rounded-none border-t">
          {draft.steps.map((step, i) => {
            const p = `steps.${i}`;
            const stepLabel = step.name || t("builder.stepNumber", { n: i + 1 });
            return (
              <OpenRow
                key={rows[i].key}
                id={rowId(rows[i].key)}
                open={rows[i].isNew || undefined}
                title={`${i + 1}. ${step.name || t("builder.untitled")}`}
                meta={[
                  t("builder.hazardCount", { count: step.hazards.length }),
                  step.ccp ? t("builder.isCcp") : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                word={wrong.has(i) ? t("builder.toFix") : undefined}
                alert
              >
                <div className="flex flex-col gap-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    {textField(
                      `${p}.name`,
                      t("builder.stepName"),
                      step.name,
                      (v) => updateStep(i, { name: v }),
                      { max: 120 },
                    )}
                    {textField(
                      `${p}.description`,
                      t("builder.stepDescription"),
                      step.description,
                      (v) => updateStep(i, { description: v }),
                      { max: 1000, optional: true },
                    )}
                  </div>

                  <fieldset className="flex flex-col gap-3">
                    <legend className="mb-1 text-sm font-bold">{t("builder.hazards")}</legend>
                    {step.hazards.map((h, j) => (
                      <div
                        key={j}
                        className="border-border grid gap-3 border-b pb-4 sm:grid-cols-[12rem_1fr_1fr_auto] sm:items-end"
                      >
                        <Field id={id(`${p}.hazards.${j}.type`)} label={t("builder.hazardType")}>
                          <Select
                            value={h.type}
                            onChange={(e) =>
                              updateStep(i, {
                                hazards: step.hazards.map((x, k) =>
                                  k === j ? { ...x, type: e.target.value as HazardType } : x,
                                ),
                              })
                            }
                          >
                            {HAZARD_TYPES.map((type) => (
                              <option key={type} value={type}>
                                {t(`hazardTypes.${type}`)}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        {textField(
                          `${p}.hazards.${j}.description`,
                          t("builder.hazardDescription"),
                          h.description,
                          (v) =>
                            updateStep(i, {
                              hazards: step.hazards.map((x, k) =>
                                k === j ? { ...x, description: v } : x,
                              ),
                            }),
                          { max: 500 },
                        )}
                        {textField(
                          `${p}.hazards.${j}.control`,
                          t("builder.hazardControl"),
                          h.control,
                          (v) =>
                            updateStep(i, {
                              hazards: step.hazards.map((x, k) =>
                                k === j ? { ...x, control: v } : x,
                              ),
                            }),
                          { max: 500 },
                        )}
                        <Button
                          type="button"
                          variant="secondary"
                          aria-label={t("builder.removeHazard", { n: j + 1, step: stepLabel })}
                          onClick={() =>
                            updateStep(i, { hazards: step.hazards.filter((_, k) => k !== j) })
                          }
                        >
                          {t("builder.removeHazardShort")}
                        </Button>
                      </div>
                    ))}
                    <Button
                      type="button"
                      variant="secondary"
                      className="self-start"
                      disabled={step.hazards.length >= 20}
                      onClick={() =>
                        updateStep(i, {
                          hazards: [
                            ...step.hazards,
                            { type: "microbiological", description: "", control: "" },
                          ],
                        })
                      }
                    >
                      {t("builder.addHazard")}
                    </Button>
                  </fieldset>

                  <label className="flex min-h-11 items-center gap-3 text-sm font-bold">
                    <input
                      data-controlled={step.ccp !== null}
                      type="checkbox"
                      role="switch"
                      className="accent-primary size-5"
                      checked={step.ccp !== null}
                      onChange={(e) =>
                        updateStep(i, { ccp: e.target.checked ? { ...EMPTY_CCP } : null })
                      }
                    />
                    {t("builder.isCcp")}
                  </label>

                  {step.ccp ? (
                    <div className="flex flex-col gap-4">
                      {textField(
                        `${p}.ccp.critical_limit`,
                        t("builder.ccp.criticalLimit"),
                        step.ccp.critical_limit,
                        (v) => updateCcp(i, { critical_limit: v }),
                        { max: 300, multiline: true, hint: t("builder.ccp.criticalLimitHint") },
                      )}
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Field
                          id={id(`${p}.ccp.limit_value`)}
                          label={t("builder.ccp.limitValue")}
                          optionalLabel={tf("optional")}
                        >
                          <Input
                            inputMode="decimal"
                            className="tabular-nums"
                            value={step.ccp.limit_value ?? ""}
                            onChange={(e) => {
                              const raw = e.target.value.trim().replace(",", ".");
                              const n = raw === "" ? null : Number(raw);
                              if (n === null || Number.isFinite(n))
                                updateCcp(i, { limit_value: n });
                            }}
                          />
                        </Field>
                        <Field
                          id={id(`${p}.ccp.limit_unit`)}
                          label={t("builder.ccp.limitUnit")}
                          optionalLabel={tf("optional")}
                        >
                          <Select
                            value={step.ccp.limit_unit ?? ""}
                            onChange={(e) =>
                              updateCcp(i, {
                                limit_unit: (e.target.value || null) as LimitUnit | null,
                              })
                            }
                          >
                            <option value="">{t("builder.ccp.noUnit")}</option>
                            {UNITS.map((u) => (
                              <option key={u} value={u}>
                                {t(`units.${u === "°C" ? "celsius" : u}`)}
                              </option>
                            ))}
                          </Select>
                        </Field>
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        {textField(
                          `${p}.ccp.monitoring`,
                          t("builder.ccp.monitoring"),
                          step.ccp.monitoring,
                          (v) => updateCcp(i, { monitoring: v }),
                          { max: 500, multiline: true },
                        )}
                        {textField(
                          `${p}.ccp.corrective_action`,
                          t("builder.ccp.correctiveAction"),
                          step.ccp.corrective_action,
                          (v) => updateCcp(i, { corrective_action: v }),
                          { max: 500, multiline: true },
                        )}
                        {textField(
                          `${p}.ccp.frequency`,
                          t("builder.ccp.frequency"),
                          step.ccp.frequency,
                          (v) => updateCcp(i, { frequency: v }),
                          { max: 120 },
                        )}
                        {textField(
                          `${p}.ccp.responsible`,
                          t("builder.ccp.responsible"),
                          step.ccp.responsible,
                          (v) => updateCcp(i, { responsible: v }),
                          { max: 120 },
                        )}
                      </div>
                      {textField(
                        `${p}.ccp.verification`,
                        t("builder.ccp.verification"),
                        step.ccp.verification,
                        (v) => updateCcp(i, { verification: v }),
                        { max: 500, multiline: true, optional: true },
                      )}
                      <fieldset className="flex flex-col gap-1">
                        <legend className="mb-1 text-sm font-medium">
                          {t("builder.ccp.records")}
                        </legend>
                        <p className="text-muted-foreground mb-2 text-sm">
                          {t("builder.ccp.recordsHint")}
                        </p>
                        {[
                          {
                            type: "deliveries" as const,
                            id: null,
                            name: t("builder.ccp.deliveries"),
                          },
                          ...equipment.map((e) => ({ type: "equipment" as const, ...e })),
                          ...cleaningTasks.map((c) => ({ type: "cleaning_task" as const, ...c })),
                        ].map((target) => {
                          const checked = step.ccp!.links.some(
                            (l) => l.type === target.type && l.id === target.id,
                          );
                          return (
                            <label
                              key={`${target.type}-${target.id ?? "all"}`}
                              className="flex min-h-11 items-center gap-3 text-sm"
                            >
                              <input
                                data-controlled={checked}
                                type="checkbox"
                                className="accent-primary size-5"
                                checked={checked}
                                disabled={!checked && step.ccp!.links.length >= 10}
                                onChange={(e) =>
                                  toggleLink(i, target.type, target.id, e.target.checked)
                                }
                              />
                              <span>
                                {target.name}
                                <span className="text-muted-foreground ml-2 text-xs">
                                  {t(`linkTypes.${target.type}`)}
                                </span>
                              </span>
                            </label>
                          );
                        })}
                      </fieldset>
                    </div>
                  ) : null}
                  <div className="border-border flex flex-wrap gap-2 border-t pt-4">
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={i === 0}
                      aria-label={t("builder.moveUp", { step: stepLabel })}
                      onClick={() => move(i, i - 1)}
                    >
                      {t("builder.moveUpShort")}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={i === draft.steps.length - 1}
                      aria-label={t("builder.moveDown", { step: stepLabel })}
                      onClick={() => move(i, i + 1)}
                    >
                      {t("builder.moveDownShort")}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      aria-label={t("builder.removeStep", { step: stepLabel })}
                      onClick={() => {
                        setRows(rows.filter((_, j) => j !== i));
                        update({ ...draft, steps: draft.steps.filter((_, j) => j !== i) });
                      }}
                    >
                      {t("builder.removeStepShort")}
                    </Button>
                  </div>
                </div>
              </OpenRow>
            );
          })}
        </OpenRows>
        <BoxBody>
          <Button
            type="button"
            variant="secondary"
            className="self-start"
            disabled={draft.steps.length >= 40}
            onClick={() => {
              const key = Math.max(-1, ...rows.map((r) => r.key)) + 1;
              setRows([...rows, { key, isNew: true }]);
              update({
                ...draft,
                steps: [...draft.steps, { name: "", description: "", hazards: [], ccp: null }],
              });
            }}
          >
            {t("builder.addStep")}
          </Button>
        </BoxBody>
      </TintBox>

      {/* At the end of the form, not over it: a bar that sticks hides what is being typed. */}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={save} disabled={pending}>
          {t("builder.save")}
        </Button>
        <Button type="button" variant="secondary" onClick={askPublish} disabled={pending}>
          {t("builder.publish")}
        </Button>
        <span className="text-muted-foreground text-sm" role="status">
          {dirty ? t("builder.unsaved") : t("builder.allSaved")}
        </span>
      </div>

      <dialog
        ref={dialog}
        aria-labelledby={id("publish-title")}
        className="bg-surface text-foreground border-border m-auto w-[min(32rem,calc(100vw-2rem))] rounded-(--radius-box) border p-0 backdrop:bg-black/40"
      >
        <div className="flex flex-col gap-4 p-5">
          <h2 id={id("publish-title")} className="text-lg font-semibold">
            {t("builder.publishTitle")}
          </h2>
          <p className="text-sm">{t("builder.publishingAs", { name: publisherName })}</p>
          <p className="text-muted-foreground text-sm">{t("builder.publishNote")}</p>
          <Field
            id={id("review-date")}
            label={t("builder.reviewDate")}
            hint={t("builder.reviewDateHint")}
          >
            <Input
              type="date"
              min={minReviewDate}
              value={reviewDate}
              onChange={(e) => setReviewDate(e.target.value)}
            />
          </Field>
          <div className="flex flex-wrap gap-3">
            <Button type="button" onClick={publish} disabled={pending || !reviewDate}>
              {t("builder.publishConfirm")}
            </Button>
            <Button type="button" variant="secondary" onClick={() => dialog.current?.close()}>
              {t("builder.cancel")}
            </Button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
