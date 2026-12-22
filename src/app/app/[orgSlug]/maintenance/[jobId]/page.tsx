import { propertyLimits } from "@/core/property-limits";
import { workspaceAt } from "@/core/department-limits";
import { DepartmentLimit } from "@/components/department-limit";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { formatPence } from "@/core/money";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { addJobNote, manageJob, setJobStatus } from "@/modules/maintenance/actions";
import {
  JOB_PRIORITIES,
  JOB_STATUSES,
  PRIORITY_TONE,
  STATUS_TONE,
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
  const { data: job } = await supabase
    .from("mt_jobs")
    .select("*")
    .eq("id", jobId)
    .eq("organisation_id", ws.organisation.id)
    .maybeSingle();
  if (!job) notFound();
  const limits = await propertyLimits(ws);
  const { ws: here, limited } = workspaceAt(ws, limits, job.location_id);
  const manager = can(here, "maintenance.manage");

  const [
    { data: location },
    { data: asset },
    { data: notes },
    people,
    photo,
    { data: handover },
    costs,
  ] = await Promise.all([
    supabase.from("locations").select("name").eq("id", job.location_id).maybeSingle(),
    job.asset_id
      ? supabase.from("mt_assets").select("id, name").eq("id", job.asset_id).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase
      .from("mt_job_notes")
      .select("id, kind, meta, body, author_id, created_at")
      .eq("job_id", job.id)
      .order("created_at", { ascending: false })
      .limit(200),
    listPeople(ws),
    job.photo_path
      ? supabase.storage.from("maintenance-photos").createSignedUrl(job.photo_path, 600)
      : Promise.resolve({ data: null }),
    job.source_type === "handover" && job.source_id
      ? supabase.from("handover_items").select("handover_id").eq("id", job.source_id).maybeSingle()
      : Promise.resolve({ data: null }),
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

  const assignee = job.assigned_to === ws.user.id;
  const open = isOpen(job.status);
  const statusOptions = manager ? [...JOB_STATUSES] : assignee ? assigneeStatuses(job.status) : [];
  const photoUrl = photo.data?.signedUrl ?? null;
  const overdue = open && job.due_on !== null && job.due_on < londonToday();
  const sourceHref =
    job.source_type === "incident" && job.source_id
      ? `/app/${slug}/issues/${job.source_id}`
      : handover
        ? `/app/${slug}/handovers/${handover.handover_id}`
        : null;
  const who = (id: string | null | undefined) => displayName(people, id) || t("someone");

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
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: base, label: t("title") }}
        eyebrow={[location?.name, asset?.name].filter(Boolean).join(" · ")}
        title={job.title}
        description={t("byline", {
          name: who(job.reported_by),
          time: formatDateTime(job.reported_at),
        })}
      />
      {reported ? <Alert tone="success">{t("reported")}</Alert> : null}

      <div className="flex flex-wrap gap-2">
        <Badge tone={PRIORITY_TONE[job.priority]}>{t(`priorities.${job.priority}`)}</Badge>
        <Badge tone={STATUS_TONE[job.status]}>{t(`statuses.${job.status}`)}</Badge>
        <Badge>{t(`kinds.${job.kind}`)}</Badge>
        {overdue ? <Badge tone="danger">{t("overdue")}</Badge> : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("details")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {job.details ? (
            <p className="whitespace-pre-wrap">{job.details}</p>
          ) : (
            <p className="text-muted-foreground text-sm">{t("noDetails")}</p>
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
          ) : null}
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">{t("equipment")}</dt>
              <dd className="font-medium">
                {asset ? (
                  <Link className="underline" href={`${base}/equipment/${asset.id}`}>
                    {asset.name}
                  </Link>
                ) : (
                  t("noEquipment")
                )}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t("form.assignee")}</dt>
              <dd className="font-medium">
                {[job.assigned_to ? who(job.assigned_to) : null, job.contractor]
                  .filter(Boolean)
                  .join(" · ") || t("unassigned")}
              </dd>
            </div>
            {job.due_on ? (
              <div>
                <dt className="text-muted-foreground">{t("form.dueOn")}</dt>
                <dd className="font-medium">{formatDate(job.due_on)}</dd>
              </div>
            ) : null}
            {job.fixed_at ? (
              <div>
                <dt className="text-muted-foreground">{t("statuses.fixed")}</dt>
                <dd className="font-medium">
                  {t("fixedBy", { name: who(job.fixed_by), time: formatDateTime(job.fixed_at) })}
                </dd>
              </div>
            ) : null}
            {cost !== null ? (
              <div>
                <dt className="text-muted-foreground">{t("cost")}</dt>
                <dd className="font-medium">{formatPence(cost)}</dd>
              </div>
            ) : null}
            {sourceHref ? (
              <div>
                <dt className="text-muted-foreground">
                  {job.source_type === "incident" ? t("fromIssue") : t("fromHandover")}
                </dt>
                <dd className="font-medium">
                  <Link className="underline" href={sourceHref}>
                    {t("viewSource")}
                  </Link>
                </dd>
              </div>
            ) : null}
          </dl>
          {job.resolution ? (
            <div className="bg-surface-muted rounded-md p-3 text-sm">
              <p className="font-semibold">{t("form.resolution")}</p>
              <p className="mt-1 whitespace-pre-wrap">{job.resolution}</p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {limited("maintenance") ? (
        <DepartmentLimit area="maintenance" failed={limits.failed} />
      ) : null}
      {costs.error ? <Alert tone="danger">{tl("costFailed")}</Alert> : null}
      {manager && open ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("manageTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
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
                  <Input id="job-due" name="dueOn" type="date" defaultValue={job.due_on ?? ""} />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="job-assignee">{t("form.assignee")}</Label>
                  <Select id="job-assignee" name="assignedTo" defaultValue={job.assigned_to ?? ""}>
                    <option value="">{t("unassigned")}</option>
                    {people.map((p) => (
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
                  <p id="job-contractor-hint" className="text-muted-foreground text-xs">
                    {t("form.contractorHint")}
                  </p>
                </div>
              </div>
              <SubmitButton className="self-start">{t("form.save")}</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      {statusOptions.length ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("statusTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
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
                  <p className="text-muted-foreground text-xs">
                    {open ? t("statusHints.waiting") : t("reopenHint")}
                  </p>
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
                  <p id="job-cost-hint" className="text-muted-foreground text-xs">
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
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("timeline")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {can(ws, "maintenance.report") ? (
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
              <SubmitButton size="sm" variant="secondary" className="self-start">
                {t("addNote")}
              </SubmitButton>
            </ActionForm>
          ) : null}
          {notes?.length ? (
            <ol className="border-border flex flex-col gap-3 border-l pl-4">
              {notes.map((n) => {
                return (
                  <li key={n.id} className="text-sm">
                    <p className="font-medium">{describe(n)}</p>
                    {n.body ? <p className="mt-0.5 whitespace-pre-wrap">{n.body}</p> : null}
                    {noteCost.has(n.id) ? (
                      <p className="mt-0.5">
                        {t("events.costLine", { cost: formatPence(noteCost.get(n.id)!) })}
                      </p>
                    ) : null}
                    <p className="text-muted-foreground text-xs">{formatDateTime(n.created_at)}</p>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="text-muted-foreground text-sm">{t("noTimeline")}</p>
          )}
        </CardContent>
      </Card>
      <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
    </div>
  );
}
