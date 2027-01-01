import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { ClientIdField } from "@/components/forms/client-id-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { listFormerPeople, listTeam } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { departmentCover } from "@/core/department-kind";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import {
  ChecklistRunner,
  type RunnerAnswer,
  type RunnerItem,
} from "@/modules/daily-operations/components/checklist-runner";
import { housekeepingAccess } from "@/modules/housekeeping/access";
import { HousekeepingLimit } from "@/modules/housekeeping/components/housekeeping-limit";
import {
  finishClean,
  inspectRoom,
  planRooms,
  reportFault,
  setOccupancy,
  setService,
  startClean,
  startInspection,
} from "@/modules/housekeeping/actions";
import {
  OCCUPANCIES,
  PRIORITIES,
  SERVICES,
  floorLabel,
  roomState,
} from "@/modules/housekeeping/constants";
import { DEFAULT_SETTINGS } from "@/modules/housekeeping/data";
import { FAULT_PRIORITIES } from "@/modules/housekeeping/lost";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("housekeeping");
  return { title: t("title") };
}

export default async function RoomPage({
  params,
}: PageProps<"/app/[orgSlug]/housekeeping/rooms/[roomId]">) {
  const { orgSlug, roomId } = await params;
  const signedIn = await getWorkspace(orgSlug);
  requireModule(signedIn, "housekeeping");
  if (!uuidSchema.safeParse(roomId).success) notFound();
  const t = await getTranslations("housekeeping");
  const slug = signedIn.organisation.slug;
  const base = `/app/${slug}/housekeeping`;
  const here = `${base}/rooms/${roomId}`;
  const org = signedIn.organisation.id;

  const supabase = await createClient();
  const [{ data: room }, { data: status }, { data: events }, team, former, cover] =
    await Promise.all([
      loaded(
        supabase
          .from("hk_rooms")
          .select("id, location_id, department_id, room_type_id, number, floor, zone, archived_at")
          .eq("id", roomId)
          .eq("organisation_id", org)
          .maybeSingle(),
      ),
      loaded(supabase.from("hk_room_status").select("*").eq("room_id", roomId).maybeSingle()),
      loaded(
        supabase
          .from("hk_room_events")
          .select("id, kind, from_value, to_value, note, mt_job_id, actor_id, at")
          .eq("room_id", roomId)
          .order("at", { ascending: false })
          .order("id")
          .limit(30),
      ),
      listTeam(signedIn),
      listFormerPeople(signedIn),
      departmentCover(signedIn),
    ]);
  if (!room || !status) notFound();
  const access = housekeepingAccess(signedIn, cover, room.location_id, room.department_id);
  const { ws } = access;

  const inspector = can(ws, "housekeeping.inspect") || can(ws, "housekeeping.manage");
  const manager = can(ws, "housekeeping.manage");
  const cleaner = can(ws, "housekeeping.clean") || inspector;
  const runId =
    status.current_run_id && ws.enabledModules.has("daily_operations")
      ? status.current_run_id
      : null;

  const [{ data: type }, { data: settingsRows }, { data: assignees }, run] = await Promise.all([
    loaded(
      supabase
        .from("hk_room_types")
        .select("name, inspect_template_id")
        .eq("id", room.room_type_id)
        .maybeSingle(),
    ),
    loaded(supabase.rpc("hk_settings_for", { p_org: org, p_location_id: room.location_id })),
    loaded(
      inspector
        ? supabase.rpc("hk_assignees", { p_org: org, p_location_id: room.location_id })
        : Promise.resolve({
            data: [] as { membership_id: string; name: string; on_shift: boolean }[],
          }),
    ),
    runId ? loadRun(supabase, runId) : Promise.resolve(null),
  ]);
  const settings = settingsRows?.[0]
    ? {
        inspectionRequired: settingsRows[0].inspection_required,
        occupancyByView: settingsRows[0].occupancy_by_view,
      }
    : DEFAULT_SETTINGS;

  const nameOfMember = new Map([...former, ...team].map((m) => [m.membershipId, m.name]));
  const nameOfUser = new Map([...former, ...team].map((m) => [m.userId, m.name]));
  const state = roomState(status, settings.inspectionRequired);
  const mine = status.assigned_to === ws.membershipId;
  const canWork = cleaner && (mine || inspector || (!status.assigned_to && access.cleans));
  const inService = status.service === "in_service";
  const archived = room.archived_at !== null;
  const runOpen = run?.status === "in_progress";
  // Faults go to Maintenance as jobs, so the card needs that module too (the database checks
  // both again).
  const maintenanceOn = ws.enabledModules.has("maintenance");
  const canReportFault = cleaner && maintenanceOn;
  const jobHref = (id: string) => `/app/${slug}/maintenance/${id}`;
  const canOccupancy = manager || can(ws, "housekeeping.occupancy") || settings.occupancyByView;
  const describe = (kind: string, from: string | null, to: string | null) => {
    switch (kind) {
      case "occupancy":
        return t("events.occupancy", {
          to: to ? t(`occupancy.${to}` as "occupancy.vacant") : "",
        });
      case "service":
        return t("events.service", { to: to ? t(`service.${to}` as "service.in_service") : "" });
      case "assigned":
        return to
          ? t("events.assigned", { name: nameOfMember.get(to) ?? t("assignedSomeone") })
          : t("events.unassigned");
      case "priority":
        return t("events.priority", { to: t(`priorities.p${to ?? "0"}` as "priorities.p0") });
      case "created":
        return t("events.created");
      default:
        return t(`events.${kind}` as "events.created");
    }
  };

  const inspecting = status.cleanliness === "clean" && inService && inspector;
  /** The next step while the room is being cleaned: start, the checklist, or finish. */
  const cleaning = archived ? null : state === "dirty" &&
    inService &&
    cleaner &&
    (access.cleans || mine) ? (
    canWork ? (
      <ActionForm action={startClean}>
        <input type="hidden" name="orgSlug" value={slug} />
        <input type="hidden" name="roomId" value={room.id} />
        <ClientIdField />
        <SubmitButton className="w-full sm:w-auto sm:self-start">
          {t("room.startCleaning")}
        </SubmitButton>
      </ActionForm>
    ) : (
      <Alert tone="info">{t("room.assignedOther")}</Alert>
    )
  ) : status.cleanliness === "in_progress" && inService && canWork ? (
    run && runOpen ? (
      <div className="flex flex-col gap-3">
        <h3 className="font-bold">{t("room.cleaningChecklist")}</h3>
        <p className="text-muted-foreground text-sm">{t("room.cleaningChecklistBody")}</p>
        {can(ws, "checklists.complete") ? (
          <ChecklistRunner
            orgSlug={slug}
            orgId={org}
            userId={ws.user.id}
            runId={run.id}
            items={run.items}
            initialAnswers={run.answers}
            returnTo={here}
          />
        ) : (
          <Alert tone="info">{t("room.checklistNoAccess")}</Alert>
        )}
      </div>
    ) : (
      <ActionForm action={finishClean}>
        <input type="hidden" name="orgSlug" value={slug} />
        <input type="hidden" name="roomId" value={room.id} />
        <ClientIdField />
        <SubmitButton className="w-full sm:w-auto sm:self-start">
          {t("room.finishCleaning")}
        </SubmitButton>
      </ActionForm>
    )
  ) : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: base, label: t("room.back") }}
        eyebrow={[
          type?.name,
          room.floor ? floorLabel(room.floor, (label) => t("group", { label })) : null,
          room.zone,
        ]
          .filter(Boolean)
          .join(" · ")}
        title={t("roomTitle", { number: room.number })}
      />

      <TintBox heading="h2" tone="peach" title={t("room.detailsTitle")}>
        <FactRows
          facts={[
            { label: t("room.state"), value: t(`states.${state}`), alert: !inService },
            {
              label: t("room.occupancyTitle"),
              value: t(`occupancy.${status.occupancy}` as "occupancy.vacant"),
            },
            !inService && {
              label: t("room.serviceLabel"),
              value: t(`service.${status.service}` as "service.in_service"),
              alert: true,
            },
            status.priority > 0 && {
              label: t("room.priority"),
              value: t(`priorities.p${status.priority}` as "priorities.p1"),
            },
            {
              label: t("room.assignee"),
              value: status.assigned_to
                ? (nameOfMember.get(status.assigned_to) ?? t("assignedSomeone"))
                : t("unassigned"),
            },
            Boolean(status.last_cleaned_at) && {
              label: t("room.lastCleaned"),
              value: formatDateTime(status.last_cleaned_at!),
            },
            Boolean(status.last_inspected_at) && {
              label: t("room.lastInspected"),
              value: formatDateTime(status.last_inspected_at!),
            },
          ]}
        />
        {archived || status.note || (status.service_job_id && maintenanceOn) || cleaning ? (
          <BoxBody>
            {archived ? <p className="font-semibold">{t("room.archived")}</p> : null}
            {status.note ? (
              <Alert tone={state === "out_of_order" ? "warning" : "info"}>{status.note}</Alert>
            ) : null}
            {status.service_job_id && maintenanceOn ? (
              <Link
                href={jobHref(status.service_job_id)}
                className="text-accent-text inline-flex min-h-11 items-center self-start font-semibold underline sm:min-h-0"
              >
                {t("fault.openRepair")}
              </Link>
            ) : null}
            {cleaning}
          </BoxBody>
        ) : null}
      </TintBox>

      {access.limited && !archived ? <HousekeepingLimit failed={cover.failed} /> : null}

      {!archived && (inspecting || inspector || canOccupancy || canReportFault || manager) ? (
        <TintBox heading="h2" tone="mauve" title={t("room.changeTitle")}>
          <OpenRows>
            {inspecting ? (
              <OpenRow open title={t("room.inspectTitle")} meta={t("room.inspectBody")}>
                <div className="flex flex-col gap-4">
                  {status.current_run_kind === "inspect" && run && runOpen ? (
                    can(ws, "checklists.complete") ? (
                      <ChecklistRunner
                        orgSlug={slug}
                        orgId={org}
                        userId={ws.user.id}
                        runId={run.id}
                        items={run.items}
                        initialAnswers={run.answers}
                        returnTo={here}
                      />
                    ) : (
                      <Alert tone="info">{t("room.checklistNoAccess")}</Alert>
                    )
                  ) : type?.inspect_template_id && ws.enabledModules.has("daily_operations") ? (
                    // The room type has an inspection checklist: the room passes only through it.
                    <ActionForm action={startInspection}>
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="roomId" value={room.id} />
                      <ClientIdField />
                      <SubmitButton className="w-full sm:w-auto sm:self-start">
                        {t("room.openInspection")}
                      </SubmitButton>
                    </ActionForm>
                  ) : (
                    <ActionForm action={inspectRoom}>
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="roomId" value={room.id} />
                      <input type="hidden" name="passed" value="1" />
                      <ClientIdField />
                      <SubmitButton className="w-full sm:w-auto sm:self-start">
                        {t("room.passInspection")}
                      </SubmitButton>
                    </ActionForm>
                  )}
                  <ActionForm action={inspectRoom}>
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="roomId" value={room.id} />
                    <input type="hidden" name="passed" value="0" />
                    <ClientIdField />
                    <Field id="hk-sendback" label={t("room.sendBackNote")}>
                      <Textarea name="note" rows={2} maxLength={500} required />
                    </Field>
                    <SubmitButton variant="secondary" size="md" className="self-start">
                      {t("room.sendBack")}
                    </SubmitButton>
                  </ActionForm>
                </div>
              </OpenRow>
            ) : null}
            {inspector ? (
              <OpenRow title={t("room.planTitle")}>
                <ActionForm action={planRooms}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="roomIds" value={room.id} />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field id="hk-assignee" label={t("room.assignee")}>
                      <Select name="assignee" defaultValue={status.assigned_to ?? "none"}>
                        <option value="none">{t("unassigned")}</option>
                        {status.assigned_to &&
                        !(assignees ?? []).some((a) => a.membership_id === status.assigned_to) ? (
                          <option value={status.assigned_to}>
                            {nameOfMember.get(status.assigned_to) ?? t("assignedSomeone")}
                          </option>
                        ) : null}
                        {(assignees ?? []).map((a) => (
                          <option key={a.membership_id} value={a.membership_id}>
                            {a.on_shift ? t("assign.onShiftName", { name: a.name }) : a.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field id="hk-priority" label={t("room.priority")}>
                      <Select name="priority" defaultValue={String(status.priority)}>
                        {PRIORITIES.map((p) => (
                          <option key={p} value={p}>
                            {t(`priorities.p${p}`)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                  <SubmitButton size="md" variant="secondary" className="self-start">
                    {t("room.savePlan")}
                  </SubmitButton>
                </ActionForm>
              </OpenRow>
            ) : null}
            {canOccupancy ? (
              <OpenRow title={t("room.occupancyTitle")} meta={t("room.occupancyBody")}>
                <ActionForm action={setOccupancy}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="roomId" value={room.id} />
                  <Field id="hk-occupancy" label={t("room.occupancyLabel")}>
                    <Select name="occupancy" defaultValue={status.occupancy}>
                      {OCCUPANCIES.map((o) => (
                        <option key={o} value={o}>
                          {t(`occupancy.${o}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <SubmitButton size="md" variant="secondary" className="self-start">
                    {t("room.saveOccupancy")}
                  </SubmitButton>
                </ActionForm>
              </OpenRow>
            ) : null}
            {canReportFault ? (
              <OpenRow title={t("fault.title")} meta={t("fault.body")}>
                <ActionForm action={reportFault}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="roomId" value={room.id} />
                  <ClientIdField />
                  <Field id="hk-fault-title" label={t("fault.what")} hint={t("fault.whatHint")}>
                    <Input name="title" required minLength={3} maxLength={80} />
                  </Field>
                  <Field
                    id="hk-fault-details"
                    label={t("fault.details")}
                    optionalLabel={t("setup.optional")}
                  >
                    <Textarea name="details" rows={3} maxLength={2000} />
                  </Field>
                  <Field id="hk-fault-priority" label={t("fault.priority")}>
                    <Select name="priority" defaultValue="normal">
                      {FAULT_PRIORITIES.map((p) => (
                        <option key={p} value={p}>
                          {t(`fault.priorities.${p}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  {inService && access.offSale ? (
                    <label className="inline-flex min-h-11 items-center gap-2 text-sm">
                      <input type="checkbox" name="outOfOrder" value="1" className="size-4" />
                      {t("fault.outOfOrder")}
                    </label>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <SubmitButton size="md" variant="secondary">
                      {t("fault.send")}
                    </SubmitButton>
                    <Button type="reset" variant="secondary" size="md">
                      {t("fault.cancel")}
                    </Button>
                  </div>
                </ActionForm>
              </OpenRow>
            ) : null}
            {manager ? (
              <OpenRow title={t("room.serviceTitle")} meta={t("room.serviceBody")}>
                <ActionForm action={setService}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="roomId" value={room.id} />
                  <Field id="hk-service" label={t("room.serviceLabel")}>
                    <Select name="service" defaultValue={status.service}>
                      {SERVICES.map((s) => (
                        <option key={s} value={s}>
                          {t(`service.${s}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    id="hk-reason"
                    label={t("room.reason")}
                    optionalLabel={t("room.reasonHint")}
                  >
                    <Textarea name="note" rows={2} maxLength={500} />
                  </Field>
                  <SubmitButton size="md" variant="secondary" className="self-start">
                    {t("room.saveService")}
                  </SubmitButton>
                </ActionForm>
              </OpenRow>
            ) : null}
          </OpenRows>
        </TintBox>
      ) : null}

      <ListRows title={t("room.history")} tone="cream">
        {(events ?? []).length === 0 ? (
          <EmptyState title={t("room.noHistory")} />
        ) : (
          (events ?? []).map((e) => (
            <ListRow
              key={e.id}
              fullTitle
              title={describe(e.kind, e.from_value, e.to_value)}
              meta={[formatDateTime(e.at), e.actor_id ? nameOfUser.get(e.actor_id) : null, e.note]
                .filter(Boolean)
                .join(" · ")}
              trailing={
                e.mt_job_id && maintenanceOn ? (
                  <Link
                    href={jobHref(e.mt_job_id)}
                    className="text-accent-text inline-flex min-h-11 items-center font-bold underline"
                  >
                    {t("fault.openJob")}
                  </Link>
                ) : null
              }
            />
          ))
        )}
      </ListRows>
    </div>
  );
}

/** The open checklist run for the room, with its checks and the latest answer to each. */
async function loadRun(supabase: Awaited<ReturnType<typeof createClient>>, runId: string) {
  const { data: run } = await loaded(
    supabase.from("checklist_runs").select("id, status, version_id").eq("id", runId).maybeSingle(),
  );
  if (!run) return null;
  const [{ data: items }, { data: responses }] = await Promise.all([
    loaded(
      supabase
        .from("checklist_items")
        .select("id, kind, label, required, min_value, max_value, unit, guidance")
        .eq("version_id", run.version_id)
        .order("position"),
    ),
    loaded(
      supabase
        .from("checklist_responses")
        .select("item_id, value_bool, value_text, value_number, photo_path, is_out_of_range")
        .eq("run_id", run.id)
        .order("responded_at", { ascending: false }),
    ),
  ]);
  const answers: Record<string, RunnerAnswer> = {};
  for (const r of responses ?? []) {
    if (answers[r.item_id]) continue;
    answers[r.item_id] = {
      valueBool: r.value_bool,
      valueText: r.value_text,
      valueNumber: r.value_number,
      photoPath: r.photo_path,
      photoUrl: null,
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
  return { id: run.id, status: run.status, items: runnerItems, answers };
}
