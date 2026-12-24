import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { PageHeader } from "@/components/app-shell/page-header";
import { SectionHeading } from "@/components/ui/section-heading";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Label, Select, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { updateIssue } from "@/modules/incidents/actions";
import {
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  STATUS_TONE,
  takesRecovery,
} from "@/modules/incidents/constants";
import { RecoveryPanel } from "@/modules/incidents/components/recovery-panel";
import { issueRowView } from "@/modules/incidents/row-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("incidents");
  return { title: t("title") };
}

export default async function IssuePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/issues/[issueId]">) {
  const { orgSlug, issueId } = await params;
  const { reported } = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "incidents");
  if (!uuidSchema.safeParse(issueId).success) notFound();
  const t = await getTranslations("incidents");
  const slug = ws.organisation.slug;

  const supabase = await createClient();
  const { data: issue } = await supabase
    .from("incident_reports")
    .select("*")
    .eq("id", issueId)
    .eq("organisation_id", ws.organisation.id)
    .maybeSingle();
  if (!issue) notFound();

  const repairOn =
    issue.kind === "maintenance" &&
    ws.enabledModules.has("maintenance") &&
    can(ws, "maintenance.report");
  const manager = can(ws, "incidents.manage");
  const recoveryOn = manager && takesRecovery(issue.kind, issue.food_category);
  const [
    { data: location },
    { data: department },
    people,
    photo,
    { data: repairJob },
    { data: recovery },
  ] = await Promise.all([
    supabase.from("locations").select("name").eq("id", issue.location_id).maybeSingle(),
    issue.department_id
      ? supabase.from("departments").select("name").eq("id", issue.department_id).maybeSingle()
      : Promise.resolve({ data: null }),
    listPeople(ws),
    issue.photo_path
      ? supabase.storage.from("incident-photos").createSignedUrl(issue.photo_path, 600)
      : Promise.resolve({ data: null }),
    repairOn
      ? supabase
          .from("mt_jobs")
          .select("id")
          .eq("organisation_id", ws.organisation.id)
          .eq("source_type", "incident")
          .eq("source_id", issue.id)
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    recoveryOn
      ? supabase
          .from("guest_recoveries")
          .select("area, cause, recovery, cost_pence, outcome, handled_by, updated_at")
          .eq("incident_id", issue.id)
          .eq("organisation_id", ws.organisation.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const canUpdate = manager || issue.assigned_to === ws.user.id;
  const photoUrl = photo.data?.signedUrl ?? null;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${slug}/issues`, label: t("title") }}
        eyebrow={[location?.name, department?.name].filter(Boolean).join(" · ")}
        title={issue.title}
        description={t("byline", {
          name: displayName(people, issue.reported_by) || t("someone"),
          time: formatDateTime(issue.reported_at),
        })}
      />
      {reported ? <Alert tone="success">{t("reported")}</Alert> : null}

      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={issueRowView(issue).pill}>{t(`severities.${issue.severity}`)}</Badge>
        <Badge tone={STATUS_TONE[issue.status as keyof typeof STATUS_TONE]}>
          {t(`statuses.${issue.status}`)}
        </Badge>
        <Badge>
          {issue.food_category
            ? `${t(`kinds.${issue.kind}`)} · ${t(`foodCategories.${issue.food_category}`)}`
            : t(`kinds.${issue.kind}`)}
        </Badge>
        {repairOn ? (
          <Link
            href={
              repairJob
                ? `/app/${slug}/maintenance/${repairJob.id}`
                : `/app/${slug}/maintenance/new?source=incident&sourceId=${issue.id}`
            }
            className="bg-surface-muted text-primary hover:bg-tint inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold sm:min-h-9"
          >
            {repairJob ? t("viewRepairJob") : t("createRepairJob")}
          </Link>
        ) : null}
      </div>

      <section aria-labelledby="details-title" className="flex flex-col gap-4">
        <SectionHeading id="details-title" title={t("details")} />
        {issue.description ? (
          <p className="max-w-[70ch] text-base leading-7 break-words whitespace-pre-wrap">
            {issue.description}
          </p>
        ) : (
          <p className="text-muted-foreground text-sm">{t("noDescription")}</p>
        )}
        {photoUrl ? (
          <a href={photoUrl} target="_blank" rel="noreferrer" className="self-start">
            {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
            <img
              src={photoUrl}
              alt={t("photoAlt", { title: issue.title })}
              className="border-border max-h-80 rounded-(--radius-box) border object-contain"
            />
          </a>
        ) : null}
        <dl className="bg-surface-muted grid gap-3 rounded-(--radius-box) p-5 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">{t("owner")}</dt>
            <dd className="font-semibold">
              {issue.assigned_to ? displayName(people, issue.assigned_to) : t("unassigned")}
            </dd>
          </div>
          {issue.resolved_at ? (
            <div>
              <dt className="text-muted-foreground">{t("statuses.resolved")}</dt>
              <dd className="font-semibold">
                {t("resolvedBy", {
                  name: displayName(people, issue.resolved_by),
                  time: formatDateTime(issue.resolved_at),
                })}
              </dd>
            </div>
          ) : null}
          {issue.resolution_notes ? (
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">{t("form.resolutionNotes")}</dt>
              <dd className="max-w-[70ch] break-words whitespace-pre-wrap">
                {issue.resolution_notes}
              </dd>
            </div>
          ) : null}
        </dl>
      </section>

      {canUpdate ? (
        <Card>
          <CardHeader>
            <CardTitle>{manager ? t("manageTitle") : t("ownerTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm action={updateIssue}>
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="issueId" value={issue.id} />
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="issue-status">{t("form.status")}</Label>
                  <Select id="issue-status" name="status" defaultValue={issue.status}>
                    {INCIDENT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {t(`statuses.${s}`)}
                      </option>
                    ))}
                  </Select>
                </div>
                {manager ? (
                  <>
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="issue-severity">{t("form.severity")}</Label>
                      <Select id="issue-severity" name="severity" defaultValue={issue.severity}>
                        {INCIDENT_SEVERITIES.map((s) => (
                          <option key={s} value={s}>
                            {t(`severities.${s}`)}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="flex flex-col gap-2 sm:col-span-2">
                      <Label htmlFor="issue-owner">{t("owner")}</Label>
                      <Select
                        id="issue-owner"
                        name="assignedTo"
                        defaultValue={issue.assigned_to ?? ""}
                      >
                        <option value="">{t("unassigned")}</option>
                        {people.map((p) => (
                          <option key={p.userId} value={p.userId}>
                            {p.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </>
                ) : null}
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="issue-notes">{t("form.resolutionNotes")}</Label>
                <Textarea
                  id="issue-notes"
                  name="resolutionNotes"
                  rows={3}
                  maxLength={2000}
                  defaultValue={issue.resolution_notes ?? ""}
                  placeholder={t("form.resolutionHint")}
                />
              </div>
              <SubmitButton className="self-start">{t("form.save")}</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : (
        <Alert tone="info">{t("staffFollowUp")}</Alert>
      )}
      {recoveryOn ? (
        <RecoveryPanel
          orgSlug={slug}
          issueId={issue.id}
          saved={recovery}
          handledByName={recovery ? displayName(people, recovery.handled_by) : ""}
        />
      ) : null}
      <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
    </div>
  );
}
