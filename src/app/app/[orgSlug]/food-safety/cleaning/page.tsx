import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FoodSafetyTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ListRows } from "@/components/ui/list-row";
import { ActionRow, BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { addDays, formatDate, formatDateTime, londonToday } from "@/core/time";
import { addCleaningTask, archiveCleaningTask } from "@/modules/food-safety/actions";
import { CleaningSignoff } from "@/modules/food-safety/components/cleaning-signoff";
import { OfflineSync } from "@/modules/food-safety/components/offline-sync";
import { PhotoLink } from "@/modules/food-safety/components/photo-link";
import { SetupNote } from "@/modules/food-safety/components/setup-note";
import { CLEANING_FREQUENCIES } from "@/modules/food-safety/constants";
import { loadNamesResult, signPhotos } from "@/modules/food-safety/data";
import { setupAccess } from "@/modules/food-safety/setup";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("foodSafety");
  return { title: t("cleaning.title") };
}

/** Cleaning due now, missed in the last week (late sign-off with a note) and done. */
export default async function CleaningPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/food-safety/cleaning">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "food_safety");
  const t = await getTranslations("foodSafety");
  const { current } = await getCurrentProperty(ws);
  const canRecord = can(ws, "food_safety.record");
  const canManage = can(ws, "food_safety.manage");
  const slug = ws.organisation.slug;

  const base = `/app/${slug}/food-safety/cleaning`;
  const tab = sp.tab === "done" || (sp.tab === "schedule" && canManage) ? sp.tab : "today";

  const header = (actions?: React.ReactNode) => (
    <>
      <PageHeader
        title={t("cleaning.title")}
        description={t("cleaning.description")}
        actions={actions}
      />
      <FoodSafetyTabs ws={ws} />
    </>
  );
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        {header()}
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
    loaded(
      ws.enabledModules.has("sop_library")
        ? supabase
            .from("sop_documents")
            .select("id, title")
            .eq("organisation_id", ws.organisation.id)
            .is("archived_at", null)
            .order("title")
        : Promise.resolve({ data: null }),
    ),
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

  const tc = await getTranslations("common");
  const adding = tab === "schedule" && setup.allowed && sp.new === "1";
  const schedulePage = `${base}?tab=schedule`;

  return (
    <div className="flex flex-col gap-6">
      {header(
        tab === "schedule" && setup.allowed && !adding ? (
          <Button asChild>
            <Link href={`${schedulePage}&new=1`}>{t("cleaning.addHeading")}</Link>
          </Button>
        ) : undefined,
      )}
      {canRecord ? <OfflineSync userId={ws.user.id} /> : null}
      <LinkTabs
        label={t("cleaning.title")}
        tabs={[
          { href: base, label: t("cleaning.tabs.today"), active: tab === "today" },
          { href: `${base}?tab=done`, label: t("cleaning.tabs.done"), active: tab === "done" },
          ...(canManage
            ? [
                {
                  href: schedulePage,
                  label: t("cleaning.tabs.schedule"),
                  active: tab === "schedule",
                },
              ]
            : []),
        ]}
      />

      {tab === "today" ? (
        <>
          {missed.length ? (
            <ListRows
              tone="cream"
              title={t("cleaning.missedTitle")}
              description={t("cleaning.missedDescription")}
              count={missed.length}
            >
              {missed.map((r) => (
                <ActionRow
                  key={`${r.task_id}-${r.period_start}`}
                  title={r.title}
                  meta={period(r)}
                  word={t("statuses.missed")}
                  alert
                >
                  {canRecord ? (
                    <CleaningSignoff
                      {...signoffProps}
                      taskId={r.task_id}
                      title={r.title}
                      periodStart={r.period_start}
                      late
                    />
                  ) : null}
                </ActionRow>
              ))}
            </ListRows>
          ) : null}
          <ListRows
            title={t("cleaning.dueTitle")}
            description={t("cleaning.dueDescription")}
            count={scheduleError ? undefined : due.length}
          >
            {scheduleError ? (
              <BoxBody>
                <Alert tone="danger">{t("loadFailed")}</Alert>
              </BoxBody>
            ) : due.length ? (
              due.map((r) => (
                <ActionRow
                  key={`${r.task_id}-${r.period_start}`}
                  title={r.title}
                  meta={[r.area, t(`frequencies.${r.frequency}`), period(r)]
                    .filter(Boolean)
                    .join(" · ")}
                >
                  {canRecord ? (
                    <CleaningSignoff
                      {...signoffProps}
                      taskId={r.task_id}
                      title={r.title}
                      periodStart={r.period_start}
                    />
                  ) : null}
                </ActionRow>
              ))
            ) : (
              <EmptyState title={t("cleaning.noneDue")} />
            )}
          </ListRows>
        </>
      ) : null}

      {tab === "done" ? (
        <>
          {photosError ? <Alert tone="danger">{t("cleaning.photosLoadFailed")}</Alert> : null}
          <ListRows
            tone="mauve"
            title={t("cleaning.doneTitle")}
            count={scheduleError ? undefined : done.length}
          >
            {scheduleError ? (
              <BoxBody>
                <Alert tone="danger">{t("loadFailed")}</Alert>
              </BoxBody>
            ) : done.length ? (
              done.map((r) => (
                <ActionRow
                  key={`${r.task_id}-${r.period_start}`}
                  title={r.title}
                  meta={
                    <>
                      <p>{period(r)}</p>
                      <p>
                        {t("cleaning.signedBy", {
                          name:
                            names.get(r.signed_by ?? "") ??
                            (r.signed_by && namesFailed ? t("notLoaded") : ""),
                          when: formatDateTime(r.signed_at),
                        })}
                        {r.note ? ` · ${r.note}` : ""}
                      </p>
                      <PhotoLink
                        url={photoOf(r.signoff_id)}
                        label={t("photo.view")}
                        missing={
                          r.signoff_id && photoPathOf.has(r.signoff_id)
                            ? t("photo.notLoaded")
                            : undefined
                        }
                      />
                    </>
                  }
                  word={t(`statuses.${r.status}`)}
                />
              ))
            ) : (
              <EmptyState title={t("cleaning.noneDone")} />
            )}
          </ListRows>
        </>
      ) : null}

      {tab === "schedule" ? (
        <>
          <SetupNote access={setup} />
          {adding ? (
            <TintBox
              heading="h2"
              tone="mauve"
              title={t("cleaning.addHeading")}
              description={t("cleaning.addDescription", { property: current.name })}
            >
              <BoxBody>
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
                <Button asChild variant="secondary" className="self-start">
                  <Link href={schedulePage}>{tc("cancel")}</Link>
                </Button>
              </BoxBody>
            </TintBox>
          ) : null}
          <ListRows
            title={t("cleaning.scheduleTitle")}
            description={t("cleaning.scheduleDescription")}
            count={tasksError ? undefined : (tasks ?? []).length}
          >
            {tasksError ? (
              <BoxBody>
                <Alert tone="danger">{t("loadFailed")}</Alert>
              </BoxBody>
            ) : (tasks ?? []).length ? (
              (tasks ?? []).map((task) => (
                <ActionRow
                  key={task.id}
                  title={task.title}
                  meta={
                    <div className="flex flex-col gap-0.5">
                      <span>
                        {[task.area, t(`frequencies.${task.frequency}`)]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      {task.method ? <span className="text-foreground">{task.method}</span> : null}
                      {task.chemicals ? (
                        <span className="text-foreground">
                          {t("cleaning.chemicalsLabel")}: {task.chemicals}
                        </span>
                      ) : null}
                      {task.sop_document_id && sopTitle.has(task.sop_document_id) ? (
                        <Link
                          href={`/app/${slug}/sops/${task.sop_document_id}`}
                          className="text-accent-text inline-flex min-h-11 items-center self-start font-semibold hover:underline"
                        >
                          {sopTitle.get(task.sop_document_id)}
                        </Link>
                      ) : null}
                    </div>
                  }
                >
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
                </ActionRow>
              ))
            ) : (
              <EmptyState title={t("cleaning.noTasks")} />
            )}
          </ListRows>
        </>
      ) : null}
    </div>
  );
}
