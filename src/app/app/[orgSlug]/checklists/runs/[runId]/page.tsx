import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AlertTriangle, Check, X } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Field, Textarea } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime } from "@/core/time";
import { countersignChecklist } from "@/modules/daily-operations/actions";
import {
  ChecklistRunner,
  type RunnerAnswer,
  type RunnerItem,
} from "@/modules/daily-operations/components/checklist-runner";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("checklists");
  return { title: t("title") };
}

export default async function RunPage({
  params,
}: PageProps<"/app/[orgSlug]/checklists/runs/[runId]">) {
  const { orgSlug, runId } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "daily_operations");
  if (!uuidSchema.safeParse(runId).success) notFound();
  const t = await getTranslations("checklists");
  const tc = await getTranslations("common");

  const supabase = await createClient();
  const { data: run } = await supabase
    .from("checklist_runs")
    .select("*")
    .eq("id", runId)
    .eq("organisation_id", ws.organisation.id)
    .maybeSingle();
  if (!run) notFound();

  const [
    { data: template },
    { data: location },
    { data: items },
    { data: responses },
    { data: verification },
  ] = await Promise.all([
    supabase.from("checklist_templates").select("name").eq("id", run.template_id).maybeSingle(),
    supabase.from("locations").select("name").eq("id", run.location_id).maybeSingle(),
    supabase
      .from("checklist_items")
      .select("id, kind, label, required, min_value, max_value, unit, guidance")
      .eq("version_id", run.version_id)
      .order("position"),
    supabase
      .from("checklist_responses")
      .select(
        "item_id, value_bool, value_text, value_number, photo_path, is_out_of_range, responded_by, responded_at",
      )
      .eq("run_id", run.id)
      .order("responded_at", { ascending: false }),
    supabase
      .from("checklist_verifications")
      .select("note, verified_by, verified_at")
      .eq("run_id", run.id)
      .maybeSingle(),
  ]);

  // Latest answer per check wins.
  const latest = new Map<string, NonNullable<typeof responses>[number]>();
  for (const r of responses ?? []) if (!latest.has(r.item_id)) latest.set(r.item_id, r);

  const photoPaths = [...latest.values()].map((r) => r.photo_path).filter((p): p is string => !!p);
  const signed = new Map<string, string>();
  if (photoPaths.length) {
    const { data } = await supabase.storage.from("evidence").createSignedUrls(photoPaths, 600);
    for (const s of data ?? []) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
  }

  const answers: Record<string, RunnerAnswer> = {};
  for (const [itemId, r] of latest) {
    answers[itemId] = {
      valueBool: r.value_bool,
      valueText: r.value_text,
      valueNumber: r.value_number,
      photoPath: r.photo_path,
      photoUrl: r.photo_path ? (signed.get(r.photo_path) ?? null) : null,
      outOfRange: r.is_out_of_range,
    };
  }

  const runnerItems: RunnerItem[] = (items ?? []).map((i) => ({
    id: i.id,
    kind: i.kind as RunnerItem["kind"],
    label: i.label,
    required: i.required,
    min: i.min_value,
    max: i.max_value,
    unit: i.unit,
    guidance: i.guidance,
  }));

  const completed = run.status === "completed";
  const people = [run.completed_by, verification?.verified_by].filter((id): id is string => !!id);
  const nameOf = new Map<string, string>();
  if (completed && people.length) {
    const { data: ps } = await supabase
      .from("profiles")
      .select("id, full_name, preferred_name")
      .in("id", people);
    for (const p of ps ?? [])
      nameOf.set(p.id, p.preferred_name || p.full_name || tc("unnamedColleague"));
  }
  const completedBy = nameOf.get(run.completed_by ?? "") ?? "";
  const outOfRange = [...latest.values()].filter((r) => r.is_out_of_range).length;
  const canCountersign =
    completed && !verification && can(ws, "checklists.manage") && run.completed_by !== ws.user.id;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${ws.organisation.slug}/checklists`, label: t("backToToday") }}
        eyebrow={`${location?.name ?? ""} · ${formatDate(run.run_date)}`}
        title={template?.name ?? t("title")}
      />

      {completed ? (
        <>
          <Alert tone="success" title={t("completedTitle")}>
            {t("completedBy", { name: completedBy, time: formatDateTime(run.completed_at) })}
          </Alert>
          {verification ? (
            <Alert tone="info" title={t("countersign.doneTitle")}>
              {t("countersign.by", {
                name: nameOf.get(verification.verified_by) ?? "",
                time: formatDateTime(verification.verified_at),
              })}
              {verification.note ? ` · ${verification.note}` : ""}
            </Alert>
          ) : null}
          {canCountersign ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("countersign.title")}</CardTitle>
                <CardDescription>
                  {outOfRange
                    ? t("countersign.descriptionOut", { count: outOfRange })
                    : t("countersign.description")}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ActionForm action={countersignChecklist}>
                  <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
                  <input type="hidden" name="runId" value={run.id} />
                  <Field
                    id="countersign-note"
                    label={t("countersign.note")}
                    optionalLabel={t("countersign.optional")}
                  >
                    <Textarea name="note" rows={2} maxLength={500} />
                  </Field>
                  <SubmitButton size="md" className="self-start">
                    {t("countersign.submit")}
                  </SubmitButton>
                </ActionForm>
              </CardContent>
            </Card>
          ) : null}
          <Card>
            <CardContent className="pt-5 sm:pt-6">
              <ol className="divide-border flex flex-col divide-y">
                {runnerItems.map((item, i) => {
                  const a = answers[item.id];
                  return (
                    <li key={item.id} className="flex flex-col gap-2 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <span className="font-medium">
                          <span className="text-muted-foreground mr-2 text-sm">{i + 1}.</span>
                          {item.label}
                        </span>
                        {a?.outOfRange ? (
                          <Badge tone="danger">
                            <AlertTriangle aria-hidden />
                            {t("runner.outOfRange")}
                          </Badge>
                        ) : null}
                      </div>
                      <div className="text-muted-foreground text-sm">
                        {!a ? (
                          t("notAnswered")
                        ) : item.kind === "check" ? (
                          <span className="inline-flex items-center gap-1">
                            {a.valueBool ? (
                              <Check className="text-success size-4" aria-hidden />
                            ) : (
                              <X className="text-danger size-4" aria-hidden />
                            )}
                            {a.valueBool ? t("runner.done") : t("notDone")}
                          </span>
                        ) : item.kind === "photo" && a.photoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={a.photoUrl}
                            alt={t("runner.photoAlt", { label: item.label })}
                            className="max-h-60 rounded-md"
                          />
                        ) : (
                          <span className="text-foreground font-medium tabular-nums">
                            {a.valueNumber ?? a.valueText}
                            {a.valueNumber !== null ? ` ${item.unit ?? ""}` : ""}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </CardContent>
          </Card>
        </>
      ) : can(ws, "checklists.complete") ? (
        <ChecklistRunner
          orgSlug={ws.organisation.slug}
          orgId={ws.organisation.id}
          userId={ws.user.id}
          runId={run.id}
          items={runnerItems}
          initialAnswers={answers}
        />
      ) : (
        <Alert tone="info">{t("inProgressReadOnly")}</Alert>
      )}
    </div>
  );
}
