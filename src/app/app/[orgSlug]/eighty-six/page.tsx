import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Ban, History } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { SectionHeading } from "@/components/ui/section-heading";
import { createClient } from "@/lib/supabase/server";
import { DepartmentLimit } from "@/components/department-limit";
import { kitchenBoards } from "@/core/kitchen-boards";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatClock, formatLongDate, nowMs } from "@/core/time";
import { backEightySix, markEightySix } from "@/modules/fnb/actions";
import { loadEightySix } from "@/modules/fnb/data";
import { AREAS_86, REASONS_86, activeEightySix } from "@/modules/fnb/rules";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("fnb");
  return { title: t("eightySix.title") };
}

/**
 * The 86 board: what is off tonight at the selected property, for kitchen and bar. Everyone with
 * Daily Operations at the property can see it; staff of the kitchen, bar and restaurant with
 * fnb.eighty_six mark items off and back.
 */
export default async function EightySixPage({ params }: PageProps<"/app/[orgSlug]/eighty-six">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "daily_operations");
  const mayEdit = can(ws, "fnb.eighty_six");
  const t = await getTranslations("fnb");
  const slug = ws.organisation.slug;

  const { current } = await getCurrentProperty(ws);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("eightySix.title")} description={t("eightySix.description")} />
        <Alert tone="info">{t("noProperty")}</Alert>
      </div>
    );
  }
  const boards = await kitchenBoards(ws, current.id);
  const canEdit = mayEdit && boards.eightySix;
  const supabase = await createClient();
  const board = await loadEightySix(ws, supabase, current.id);
  const now = new Date(nowMs());
  const active = activeEightySix(board.rows, now);
  const activeIds = new Set(active.map((r) => r.id));
  const earlier = board.rows.filter((r) => !activeIds.has(r.id));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date())} · ${current.name}`}
        title={t("eightySix.title")}
        description={t("eightySix.description")}
      />
      {board.failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}
      {!mayEdit ? <Alert tone="info">{t("eightySix.readOnly")}</Alert> : null}
      {mayEdit && !canEdit ? <DepartmentLimit area="eightySix" failed={boards.failed} /> : null}

      <div className="grid gap-6 lg:grid-cols-[1fr_2fr]">
        {canEdit ? (
          <Card className="self-start">
            <CardContent className="pt-6">
              <h2 className="mb-1 text-base font-bold">{t("eightySix.mark")}</h2>
              <p className="text-muted-foreground mb-4 text-sm">{t("eightySix.markHint")}</p>
              <ActionForm action={markEightySix}>
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="locationId" value={current.id} />
                <Field id="e86-name" label={t("eightySix.item")}>
                  <Input name="name" required minLength={2} maxLength={120} />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field id="e86-area" label={t("eightySix.area")}>
                    <Select name="area" defaultValue="kitchen">
                      {AREAS_86.map((a) => (
                        <option key={a} value={a}>
                          {t(`eightySix.areas.${a}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field id="e86-reason" label={t("eightySix.reason")}>
                    <Select name="reason" defaultValue="ran_out">
                      {REASONS_86.map((r) => (
                        <option key={r} value={r}>
                          {t(`eightySix.reasons.${r}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Field id="e86-note" label={t("eightySix.note")} optionalLabel={t("optional")}>
                  <Input name="note" maxLength={200} />
                </Field>
                <SubmitButton size="md" className="self-start">
                  <Ban aria-hidden />
                  {t("eightySix.submit")}
                </SubmitButton>
              </ActionForm>
            </CardContent>
          </Card>
        ) : null}

        <div className="flex flex-col gap-6">
          <section aria-labelledby="e86-active" className="flex flex-col gap-3">
            <SectionHeading id="e86-active" icon={Ban} title={t("eightySix.active")} />
            {AREAS_86.map((area) => {
              const rows = active.filter((r) => r.area === area);
              return (
                <div key={area} className="flex flex-col gap-2">
                  <h3 className="text-muted-foreground text-sm font-bold">
                    {t(`eightySix.areas.${area}`)}
                  </h3>
                  {rows.length === 0 ? (
                    <p className="text-muted-foreground text-sm">{t("eightySix.noneActive")}</p>
                  ) : (
                    <ul className="border-border bg-surface divide-border divide-y rounded-2xl border">
                      {rows.map((r) => (
                        <li key={r.id} className="flex flex-wrap items-center gap-3 p-4">
                          <div className="flex min-w-0 flex-1 flex-col gap-1">
                            <p className="font-semibold">{r.name}</p>
                            <p className="text-muted-foreground text-sm">
                              {t(`eightySix.reasons.${r.reason}`)} ·{" "}
                              {t("eightySix.since", { time: formatClock(r.marked_at) })}
                              {r.note ? ` · ${r.note}` : null}
                            </p>
                          </div>
                          <Badge tone="danger">86</Badge>
                          {canEdit ? (
                            <ActionForm action={backEightySix}>
                              <input type="hidden" name="orgSlug" value={slug} />
                              <input type="hidden" name="entryId" value={r.id} />
                              <SubmitButton
                                size="sm"
                                variant="secondary"
                                aria-label={t("eightySix.backLabel", { name: r.name })}
                              >
                                {t("eightySix.back")}
                              </SubmitButton>
                            </ActionForm>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </section>

          <section aria-labelledby="e86-history" className="flex flex-col gap-3">
            <SectionHeading id="e86-history" icon={History} title={t("eightySix.history")} />
            {earlier.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t("eightySix.noHistory")}</p>
            ) : (
              <ul className="border-border bg-surface divide-border divide-y rounded-2xl border">
                {earlier.map((r) => (
                  <li key={r.id} className="flex flex-col gap-1 p-4">
                    <p className="font-semibold">{r.name}</p>
                    <p className="text-muted-foreground text-sm">
                      {t(`eightySix.areas.${r.area}`)} · {t(`eightySix.reasons.${r.reason}`)} ·{" "}
                      {r.back_at
                        ? t("eightySix.backAt", { time: formatClock(r.back_at) })
                        : t("eightySix.expired")}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
