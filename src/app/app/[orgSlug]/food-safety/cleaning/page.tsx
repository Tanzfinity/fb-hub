import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { SprayCan } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { FoodSafetyTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { addDays, formatDate, formatDateTime, londonToday } from "@/core/time";
import { addCleaningTask, archiveCleaningTask } from "@/modules/food-safety/actions";
import { CleaningSignoff } from "@/modules/food-safety/components/cleaning-signoff";
import { OfflineSync } from "@/modules/food-safety/components/offline-sync";
import { PhotoLink } from "@/modules/food-safety/components/photo-link";
import { SetupNote } from "@/modules/food-safety/components/setup-note";
import { CLEANING_FREQUENCIES, CLEANING_STATUS_TONE } from "@/modules/food-safety/constants";
import { loadNamesResult, signPhotos } from "@/modules/food-safety/data";
import { setupAccess } from "@/modules/food-safety/setup";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("foodSafety");
  return { title: t("cleaning.title") };
}

/** Cleaning due now, missed in the last week (late sign-off with a note) and done. */
export default async function CleaningPage({
  params,
}: PageProps<"/app/[orgSlug]/food-safety/cleaning">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "food_safety");
  const t = await getTranslations("foodSafety");
  const { current } = await getCurrentProperty(ws);
  const canRecord = can(ws, "food_safety.record");
  const canManage = can(ws, "food_safety.manage");
  const slug = ws.organisation.slug;

  const header = (
    <>
      <PageHeader
        eyebrow={t("title")}
        title={t("cleaning.title")}
        description={t("cleaning.description")}
      />
      <FoodSafetyTabs ws={ws} />
    </>
  );
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Alert tone="info">{t("noProperty")}</Alert>
      </div>
    );
  }

  const today = londonToday();
  const supabase = await createClient();
  const [
    setup,
    { data: schedule, error: scheduleError },
    { data: tasks, error: tasksError },
    { data: sops },
  ] = await Promise.all([
    setupAccess(ws, current.id),
    supabase.rpc("fs_cleaning_schedule", {
      p_org: ws.organisation.id,
      p_from: addDays(today, -8),
      p_to: today,
    }),
    canManage
      ? supabase
          .from("fs_cleaning_tasks")
          .select("id, title, area, frequency, method, chemicals, sop_document_id")
          .eq("organisation_id", ws.organisation.id)
          .eq("location_id", current.id)
          .is("archived_at", null)
          .order("title")
      : Promise.resolve({ data: null, error: null }),
    ws.enabledModules.has("sop_library")
      ? supabase
          .from("sop_documents")
          .select("id, title")
          .eq("organisation_id", ws.organisation.id)
          .is("archived_at", null)
          .order("title")
      : Promise.resolve({ data: null }),
  ]);
  const rows = (schedule ?? []).filter((r) => r.location_id === current.id);
  const due = rows.filter((r) => r.status === "due");
  const missed = rows.filter((r) => r.status === "missed" && r.period_end >= addDays(today, -7));
  const done = rows.filter((r) => r.status === "done" || r.status === "late");
  const signoffIds = done.map((r) => r.signoff_id).filter((id): id is string => !!id);
  const [{ names, failed: namesFailed }, { data: signoffPhotos, error: photosError }] =
    await Promise.all([
      loadNamesResult(
        supabase,
        done.map((r) => r.signed_by),
      ),
      signoffIds.length
        ? supabase
            .from("fs_cleaning_signoffs")
            .select("id, photo_path")
            .in("id", signoffIds)
            .not("photo_path", "is", null)
        : Promise.resolve({ data: [] as { id: string; photo_path: string | null }[], error: null }),
    ]);
  const photoPathOf = new Map((signoffPhotos ?? []).map((p) => [p.id, p.photo_path]));
  const photos = await signPhotos(supabase, [...photoPathOf.values()]);
  const photoOf = (signoffId: string | null) => {
    const path = signoffId ? photoPathOf.get(signoffId) : null;
    return path ? photos.get(path) : undefined;
  };
  const signoffProps = { orgSlug: slug, orgId: ws.organisation.id, userId: ws.user.id };
  const sopTitle = new Map((sops ?? []).map((s) => [s.id, s.title]));
  const period = (r: { frequency: string; period_start: string; period_end: string }) =>
    r.frequency === "daily"
      ? formatDate(r.period_start)
      : t("cleaning.periodRange", {
          from: formatDate(r.period_start),
          to: formatDate(r.period_end),
        });

  return (
    <div className="flex flex-col gap-6">
      {header}
      {canRecord ? <OfflineSync userId={ws.user.id} /> : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("cleaning.dueTitle")}</CardTitle>
          <CardDescription>{t("cleaning.dueDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          {scheduleError ? (
            <Alert tone="danger">{t("loadFailed")}</Alert>
          ) : due.length ? (
            <ul className="divide-border flex flex-col divide-y">
              {due.map((r) => (
                <li
                  key={`${r.task_id}-${r.period_start}`}
                  className="flex flex-wrap items-center gap-3 py-3"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-semibold">{r.title}</span>
                    <span className="text-muted-foreground text-sm">
                      {[r.area, t(`frequencies.${r.frequency}`), period(r)]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  {canRecord ? (
                    <CleaningSignoff
                      {...signoffProps}
                      taskId={r.task_id}
                      title={r.title}
                      periodStart={r.period_start}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={SprayCan} title={t("cleaning.noneDue")} />
          )}
        </CardContent>
      </Card>

      {missed.length ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("cleaning.missedTitle")}</CardTitle>
            <CardDescription>{t("cleaning.missedDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-border flex flex-col divide-y">
              {missed.map((r) => (
                <li key={`${r.task_id}-${r.period_start}`} className="flex flex-col gap-3 py-3">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{r.title}</span>
                    <Badge tone="danger">{t("statuses.missed")}</Badge>
                    <span className="text-muted-foreground text-sm">{period(r)}</span>
                  </span>
                  {canRecord ? (
                    <CleaningSignoff
                      {...signoffProps}
                      taskId={r.task_id}
                      title={r.title}
                      periodStart={r.period_start}
                      late
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("cleaning.doneTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {photosError ? <Alert tone="danger">{t("cleaning.photosLoadFailed")}</Alert> : null}
          {scheduleError ? (
            <Alert tone="danger">{t("loadFailed")}</Alert>
          ) : done.length ? (
            <ul className="divide-border flex flex-col divide-y">
              {done.map((r) => (
                <li key={`${r.task_id}-${r.period_start}`} className="flex flex-col gap-1 py-3">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{r.title}</span>
                    <Badge tone={CLEANING_STATUS_TONE[r.status]}>{t(`statuses.${r.status}`)}</Badge>
                    <span className="text-muted-foreground text-sm">{period(r)}</span>
                  </span>
                  <span className="text-muted-foreground text-sm">
                    {t("cleaning.signedBy", {
                      name:
                        names.get(r.signed_by ?? "") ??
                        (r.signed_by && namesFailed ? t("notLoaded") : ""),
                      when: formatDateTime(r.signed_at),
                    })}
                    {r.note ? ` · ${r.note}` : ""}
                  </span>
                  <PhotoLink
                    url={photoOf(r.signoff_id)}
                    label={t("photo.view")}
                    missing={
                      r.signoff_id && photoPathOf.has(r.signoff_id)
                        ? t("photo.notLoaded")
                        : undefined
                    }
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">{t("cleaning.noneDone")}</p>
          )}
        </CardContent>
      </Card>

      {canManage ? (
        <>
          <SetupNote access={setup} />
          <Card>
            <CardHeader>
              <CardTitle>{t("cleaning.scheduleTitle")}</CardTitle>
              <CardDescription>{t("cleaning.scheduleDescription")}</CardDescription>
            </CardHeader>
            <CardContent>
              {tasksError ? (
                <Alert tone="danger">{t("loadFailed")}</Alert>
              ) : (tasks ?? []).length ? (
                <ul className="divide-border flex flex-col divide-y">
                  {(tasks ?? []).map((task) => (
                    <li key={task.id} className="flex items-start gap-3 py-3">
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="font-semibold">{task.title}</span>
                        <span className="text-muted-foreground text-sm">
                          {[task.area, t(`frequencies.${task.frequency}`)]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                        {task.method ? <span className="text-sm">{task.method}</span> : null}
                        {task.chemicals ? (
                          <span className="text-sm">
                            {t("cleaning.chemicalsLabel")}: {task.chemicals}
                          </span>
                        ) : null}
                        {task.sop_document_id && sopTitle.has(task.sop_document_id) ? (
                          <Link
                            href={`/app/${slug}/sops/${task.sop_document_id}`}
                            className="text-primary text-sm underline-offset-4 hover:underline"
                          >
                            {sopTitle.get(task.sop_document_id)}
                          </Link>
                        ) : null}
                      </span>
                      {setup.allowed ? (
                        <ActionForm action={archiveCleaningTask} className="gap-0">
                          <input type="hidden" name="orgSlug" value={slug} />
                          <input type="hidden" name="taskId" value={task.id} />
                          <SubmitButton
                            variant="ghost"
                            size="sm"
                            aria-label={t("cleaning.archiveNamed", { name: task.title })}
                          >
                            {t("cleaning.archive")}
                          </SubmitButton>
                        </ActionForm>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground text-sm">{t("cleaning.noTasks")}</p>
              )}
            </CardContent>
          </Card>

          {setup.allowed ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("cleaning.addHeading")}</CardTitle>
                <CardDescription>
                  {t("cleaning.addDescription", { property: current.name })}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ActionForm action={addCleaningTask}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="locationId" value={current.id} />
                  <Field id="clean-title" label={t("cleaning.fields.title")}>
                    <Input name="title" required minLength={2} maxLength={120} />
                  </Field>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field
                      id="clean-area"
                      label={t("cleaning.fields.area")}
                      optionalLabel={t("optional")}
                    >
                      <Input name="area" maxLength={80} />
                    </Field>
                    <Field id="clean-frequency" label={t("cleaning.fields.frequency")}>
                      <Select name="frequency" defaultValue="daily">
                        {CLEANING_FREQUENCIES.map((f) => (
                          <option key={f} value={f}>
                            {t(`frequencies.${f}`)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                  <Field
                    id="clean-method"
                    label={t("cleaning.fields.method")}
                    optionalLabel={t("optional")}
                  >
                    <Textarea name="method" rows={3} maxLength={1000} />
                  </Field>
                  <Field
                    id="clean-chemicals"
                    label={t("cleaning.fields.chemicals")}
                    hint={t("cleaning.fields.chemicalsHint")}
                    optionalLabel={t("optional")}
                  >
                    <Input name="chemicals" maxLength={300} />
                  </Field>
                  {(sops ?? []).length ? (
                    <Field
                      id="clean-sop"
                      label={t("cleaning.fields.sop")}
                      optionalLabel={t("optional")}
                    >
                      <Select name="sopId" defaultValue="">
                        <option value="">{t("cleaning.fields.noSop")}</option>
                        {(sops ?? []).map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.title}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  ) : null}
                  <SubmitButton className="self-start">{t("cleaning.add")}</SubmitButton>
                </ActionForm>
              </CardContent>
            </Card>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
