import { propertyLimits } from "@/core/property-limits";
import { workspaceAt } from "@/core/department-limits";
import { DepartmentLimit } from "@/components/department-limit";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { BoxBody, FACT_UNDER, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Alert } from "@/components/ui/feedback";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { LoadProblem } from "@/components/load-problem";
import { loaded } from "@/lib/supabase/loaded";
import { displayName, listPeople, listPeopleEver, withCurrent } from "@/core/people";
import { formatPence } from "@/core/money";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { addJobNote, manageJob, setJobStatus } from "@/modules/maintenance/actions";
import {
  JOB_PRIORITIES,
  JOB_STATUSES,
  assigneeStatuses,
  isOpen,
} from "@/modules/maintenance/constants";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("maintenance");
  return { title: t("title") };
}

type Meta = {
  from?: string;
  to?: string;
  assigned_to?: string | null;
  contractor?: string | null;
  due_on?: string | null;
};

export default async function JobPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/maintenance/[jobId]">) {
  const { orgSlug, jobId } = await params;
  const { reported } = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "maintenance");
  if (!uuidSchema.safeParse(jobId).success) notFound();
  const t = await getTranslations("maintenance");
  const tl = await getTranslations("departmentLimits");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/maintenance`;

  const supabase = await createClient();
  const { data: job } = await loaded(
    supabase
      .from("mt_jobs")
      .select("*")
      .eq("id", jobId)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle(),
  );
  if (!job) notFound();
  const limits = await propertyLimits(ws);
  const { ws: here, limited } = workspaceAt(ws, limits, job.location_id);
  const manager = can(here, "maintenance.manage");

  const [
    { data: location },
    { data: asset },
    { data: notes },
    people,
    everyone,
    photo,
    { data: handover },
    { data: issue },
    costs,
  ] = await Promise.all([
    loaded(supabase.from("locations").select("name").eq("id", job.location_id).maybeSingle()),
    loaded(
      job.asset_id
        ? supabase.from("mt_assets").select("id, name").eq("id", job.asset_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ),
    loaded(
      supabase
        .from("mt_job_notes")
        .select("id, kind, meta, body, author_id, created_at")
        .eq("job_id", job.id)
        .order("created_at", { ascending: false })
        .limit(200),
    ),
    listPeople(ws),
    listPeopleEver(ws),
    job.photo_path
      ? supabase.storage.from("maintenance-photos").createSignedUrl(job.photo_path, 600)
      : Promise.resolve({ data: null }),
    loaded(
      job.source_type === "handover" && job.source_id
        ? supabase
            .from("handover_items")
            .select("handover_id")
            .eq("id", job.source_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ),
    // Whoever can see the job can't always see the issue it came from: no link to a page they can't open.
    loaded(
      job.source_type === "incident" && job.source_id && ws.enabledModules.has("incidents")
        ? supabase.from("incident_reports").select("id").eq("id", job.source_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ),
    // What it cost is kept apart from the job: only the people who manage repairs here read it.
    manager
      ? supabase
          .from("mt_job_costs")
          .select("note_id, cost_pence")
          .eq("organisation_id", ws.organisation.id)
          .eq("job_id", job.id)
          .limit(1000)
      : Promise.resolve({ data: null, error: null }),
  ]);
  const cost = costs.data?.find((c) => c.note_id === null)?.cost_pence ?? null;
  const noteCost = new Map((costs.data ?? []).map((c) => [c.note_id, c.cost_pence]));

  const owners = await withCurrent(ws, people, job.assigned_to);
  const assignee = job.assigned_to === ws.user.id;
  const open = isOpen(job.status);
  const statusOptions = manager ? [...JOB_STATUSES] : assignee ? assigneeStatuses(job.status) : [];
  const photoUrl = photo.data?.signedUrl ?? null;
  const overdue = open && job.due_on !== null && job.due_on < londonToday();
  const sourceHref = issue
    ? `/app/${slug}/issues/${issue.id}`
    : handover
      ? `/app/${slug}/handovers/${handover.handover_id}`
      : null;
  const who = (id: string | null | undefined) => displayName(everyone, id) || t("someone");

  function describe(n: { kind: string; meta: unknown; author_id: string | null }) {
    const m = (n.meta ?? {}) as Meta;
    const name = who(n.author_id);
    switch (n.kind) {
      case "status":
        return t("events.status", {
          name,
          from: t(`statuses.${m.from ?? "reported"}`),
          to: t(`statuses.${m.to ?? "reported"}`),
        });
      case "assigned": {
        const target = [m.assigned_to ? who(m.assigned_to) : null, m.contractor]
          .filter(Boolean)
          .join(" · ");
        return target
          ? t("events.assigned", { name, who: target })
          : t("events.unassignedEvent", { name });
      }
      case "priority":
        return t("events.priority", {
          name,
          from: t(`priorities.${m.from ?? "normal"}`),
          to: t(`priorities.${m.to ?? "normal"}`),
        });
      case "due":
        return m.due_on
          ? t("events.due", { name, date: formatDate(m.due_on) })
          : t("events.dueCleared", { name });
      default:
        return t("events.note", { name });
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: base, label: t("title") }}
        title={job.title}
        eyebrow={[
          location?.name,
          t("byline", { name: who(job.reported_by), time: formatDateTime(job.reported_at) }),
        ]
          .filter(Boolean)
          .join(" · ")}
      />
      {reported ? <Alert tone="success">{t("reported")}</Alert> : null}

      <TintBox heading="h2" title={t("details")} tone="peach">
        <BoxBody>
          {job.details ? (
            <p className="break-words whitespace-pre-wrap">{job.details}</p>
          ) : (
            <p className="text-muted-foreground">{t("noDetails")}</p>
          )}
          {photoUrl ? (
            <a href={photoUrl} target="_blank" rel="noreferrer" className="self-start">
              {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
              <img
                src={photoUrl}
                alt={t("photoAlt", { title: job.title })}
                className="border-border max-h-80 rounded-md border object-contain"
              />
            </a>
          ) : job.photo_path ? (
            <LoadProblem part="photo" />
          ) : null}
        </BoxBody>
        <FactRows
          phoneFit
          className={FACT_UNDER}
          facts={[
            {
              label: t("form.status"),
              value: [t(`statuses.${job.status}`), overdue ? t("overdue") : null]
                .filter(Boolean)
                .join(" · "),
              alert: overdue,
            },
            {
              label: t("form.priority"),
              value: t(`priorities.${job.priority}`),
              alert: open && job.priority === "urgent",
            },
            { label: t("register.fields.category"), value: t(`kinds.${job.kind}`) },
            {
              label: t("equipment"),
              value: asset ? (
                <Link className="underline" href={`${base}/equipment/${asset.id}`}>
                  {asset.name}
                </Link>
              ) : (
                t("noEquipment")
              ),
            },
            {
              label: t("form.assignee"),
              value:
                [job.assigned_to ? who(job.assigned_to) : null, job.contractor]
                  .filter(Boolean)
                  .join(" · ") || t("unassigned"),
            },
            job.due_on
              ? { label: t("form.dueOn"), value: formatDate(job.due_on), alert: overdue }
              : null,
            job.fixed_at
              ? {
                  label: t("statuses.fixed"),
                  value: t("fixedBy", {
                    name: who(job.fixed_by),
                    time: formatDateTime(job.fixed_at),
                  }),
                }
              : null,
            cost !== null ? { label: t("cost"), value: formatPence(cost) } : null,
            sourceHref
              ? {
                  label: job.source_type === "incident" ? t("fromIssue") : t("fromHandover"),
                  value: (
                    <Link className="underline" href={sourceHref}>
                      {t("viewSource")}
                    </Link>
                  ),
                }
              : null,
            job.resolution
              ? {
                  label: t("form.resolution"),
                  value: <span className="whitespace-pre-wrap">{job.resolution}</span>,
                }
              : null,
          ]}
        />
      </TintBox>

      {limited("maintenance") ? (
        <DepartmentLimit area="maintenance" failed={limits.failed} />
      ) : null}
      {costs.error ? <Alert tone="danger">{tl("costFailed")}</Alert> : null}
      {(manager && open) || statusOptions.length ? (
        <TintBox heading="h2" title={t("changeTitle")} tone="mauve">
          <OpenRows>
            {statusOptions.length ? (
              <OpenRow title={t("statusTitle")} open>
                <ActionForm action={setJobStatus}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="jobId" value={job.id} />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="job-status">{t("form.status")}</Label>
                      <Select id="job-status" name="status" defaultValue={job.status}>
                        {statusOptions.map((s) => (
                          <option key={s} value={s}>
                            {t(`statuses.${s}`)}
                          </option>
                        ))}
                      </Select>
                      {/* The waiting words only for a job that is waiting. */}
                      {open && job.status !== "waiting" ? null : (
                        <p className="text-muted-foreground text-sm">
                          {open ? t("statusHints.waiting") : t("reopenHint")}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="job-cost">
                        {t("cost")}
                        <span className="text-muted-foreground ml-1 font-normal">
                          ({t("form.optional")})
                        </span>
                      </Label>
                      <Input
                        id="job-cost"
                        name="cost"
                        inputMode="decimal"
                        maxLength={20}
                        aria-describedby="job-cost-hint"
                      />
                      <p id="job-cost-hint" className="text-muted-foreground text-sm">
                        {t("costHint")}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="job-text">{t("form.resolution")}</Label>
                    <Textarea
                      id="job-text"
                      name="text"
                      rows={3}
                      maxLength={2000}
                      placeholder={t("form.resolutionHint")}
                    />
                  </div>
                  <SubmitButton className="self-start">{t("form.saveStatus")}</SubmitButton>
                </ActionForm>
              </OpenRow>
            ) : null}
            {manager && open ? (
              <OpenRow title={t("manageTitle")}>
                <ActionForm action={manageJob}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="jobId" value={job.id} />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="job-priority">{t("form.priority")}</Label>
                      <Select id="job-priority" name="priority" defaultValue={job.priority}>
                        {JOB_PRIORITIES.map((p) => (
                          <option key={p} value={p}>
                            {t(`priorities.${p}`)}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="job-due">{t("form.dueOn")}</Label>
                      <Input
                        id="job-due"
                        name="dueOn"
                        type="date"
                        defaultValue={job.due_on ?? ""}
                      />
                    </div>
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="job-assignee">{t("form.assignee")}</Label>
                      <Select
                        id="job-assignee"
                        name="assignedTo"
                        defaultValue={job.assigned_to ?? ""}
                      >
                        <option value="">{t("unassigned")}</option>
                        {owners.map((p) => (
                          <option key={p.userId} value={p.userId}>
                            {p.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="job-contractor">{t("form.contractor")}</Label>
                      <Input
                        id="job-contractor"
                        name="contractor"
                        maxLength={120}
                        defaultValue={job.contractor ?? ""}
                        aria-describedby="job-contractor-hint"
                      />
                      <p id="job-contractor-hint" className="text-muted-foreground text-sm">
                        {t("form.contractorHint")}
                      </p>
                    </div>
                  </div>
                  <SubmitButton variant="secondary" className="self-start">
                    {t("form.save")}
                  </SubmitButton>
                </ActionForm>
              </OpenRow>
            ) : null}
          </OpenRows>
        </TintBox>
      ) : null}

      <TintBox heading="h2" title={t("timeline")} tone="cream">
        {can(ws, "maintenance.report") ? (
          <BoxBody>
            <ActionForm action={addJobNote}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="jobId" value={job.id} />
              <Label htmlFor="job-note">{t("addNote")}</Label>
              <Textarea
                id="job-note"
                name="body"
                rows={2}
                required
                maxLength={2000}
                placeholder={t("notePlaceholder")}
              />
              <SubmitButton variant="secondary" className="self-start">
                {t("addNote")}
              </SubmitButton>
            </ActionForm>
          </BoxBody>
        ) : null}
        {notes?.length ? (
          <ol className="divide-border border-border divide-y border-t">
            {notes.map((n) => {
              return (
                <li key={n.id} className="px-5 py-3">
                  <p className="font-semibold">{describe(n)}</p>
                  {n.body ? (
                    <p className="mt-0.5 break-words whitespace-pre-wrap">{n.body}</p>
                  ) : null}
                  {noteCost.has(n.id) ? (
                    <p className="mt-0.5">
                      {t("events.costLine", { cost: formatPence(noteCost.get(n.id)!) })}
                    </p>
                  ) : null}
                  <p className="text-muted-foreground text-sm">{formatDateTime(n.created_at)}</p>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="border-border text-muted-foreground border-t px-5 py-3">
            {t("noTimeline")}
          </p>
        )}
      </TintBox>
      <p className="text-muted-foreground text-sm">{t("disclaimer")}</p>
    </div>
  );
}
