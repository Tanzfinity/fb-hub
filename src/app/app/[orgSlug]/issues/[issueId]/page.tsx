import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { PageHeader } from "@/components/app-shell/page-header";
import { BoxBody, FACT_UNDER, FactRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Alert } from "@/components/ui/feedback";
import { Label, Select, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { LoadProblem } from "@/components/load-problem";
import { loaded } from "@/lib/supabase/loaded";
import { displayName, listPeople, listPeopleEver, withCurrent } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { updateIssue } from "@/modules/incidents/actions";
import {
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  takesRecovery,
} from "@/modules/incidents/constants";
import { RecoveryPanel } from "@/modules/incidents/components/recovery-panel";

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
  const { data: issue } = await loaded(
    supabase
      .from("incident_reports")
      .select("*")
      .eq("id", issueId)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle(),
  );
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
    everyone,
    photo,
    { data: repairJob },
    { data: recovery },
  ] = await Promise.all([
    loaded(supabase.from("locations").select("name").eq("id", issue.location_id).maybeSingle()),
    loaded(
      issue.department_id
        ? supabase.from("departments").select("name").eq("id", issue.department_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ),
    listPeople(ws),
    listPeopleEver(ws),
    issue.photo_path
      ? supabase.storage.from("incident-photos").createSignedUrl(issue.photo_path, 600)
      : Promise.resolve({ data: null }),
    loaded(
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
    ),
    loaded(
      recoveryOn
        ? supabase
            .from("guest_recoveries")
            .select("area, cause, recovery, cost_pence, outcome, handled_by, updated_at")
            .eq("incident_id", issue.id)
            .eq("organisation_id", ws.organisation.id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ),
  ]);

  const owners = await withCurrent(ws, people, issue.assigned_to);
  const canUpdate = manager || issue.assigned_to === ws.user.id;
  // What the form starts from: a save changes only what the person changed.
  const issueWas = JSON.stringify({
    status: issue.status,
    severity: issue.severity,
    assignedTo: issue.assigned_to ?? "",
    resolutionNotes: issue.resolution_notes ?? "",
  });
  const photoUrl = photo.data?.signedUrl ?? null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${slug}/issues`, label: t("title") }}
        title={issue.title}
        eyebrow={[
          location?.name,
          department?.name,
          t("byline", {
            name: displayName(everyone, issue.reported_by) || t("someone"),
            time: formatDateTime(issue.reported_at),
          }),
        ]
          .filter(Boolean)
          .join(" · ")}
      />
      {reported ? <Alert tone="success">{t("reported")}</Alert> : null}

      <TintBox
        heading="h2"
        title={t("details")}
        tone="peach"
        action={
          repairOn ? (
            <Link
              href={
                repairJob
                  ? `/app/${slug}/maintenance/${repairJob.id}`
                  : `/app/${slug}/maintenance/new?source=incident&sourceId=${issue.id}`
              }
              className="text-accent-text inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline"
            >
              {repairJob ? t("viewRepairJob") : t("createRepairJob")}
            </Link>
          ) : undefined
        }
      >
        <BoxBody>
          {issue.description ? (
            <p className="max-w-[70ch] text-base leading-7 break-words whitespace-pre-wrap">
              {issue.description}
            </p>
          ) : (
            <p className="text-muted-foreground">{t("noDescription")}</p>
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
          ) : issue.photo_path ? (
            <LoadProblem part="photo" />
          ) : null}
        </BoxBody>
        <FactRows
          phoneFit
          className={FACT_UNDER}
          facts={[
            { label: t("form.status"), value: t(`statuses.${issue.status}`) },
            {
              label: t("form.severity"),
              value: t(`severities.${issue.severity}`),
              alert:
                issue.status !== "resolved" &&
                (issue.severity === "critical" || issue.severity === "high"),
            },
            {
              label: t("form.kind"),
              value: issue.food_category
                ? `${t(`kinds.${issue.kind}`)} · ${t(`foodCategories.${issue.food_category}`)}`
                : t(`kinds.${issue.kind}`),
            },
            {
              label: t("owner"),
              value: issue.assigned_to ? displayName(everyone, issue.assigned_to) : t("unassigned"),
            },
            issue.resolved_at
              ? {
                  label: t("statuses.resolved"),
                  value: t("resolvedBy", {
                    name: displayName(everyone, issue.resolved_by),
                    time: formatDateTime(issue.resolved_at),
                  }),
                }
              : null,
            issue.resolution_notes
              ? {
                  label: t("form.resolutionNotes"),
                  value: <span className="whitespace-pre-wrap">{issue.resolution_notes}</span>,
                }
              : null,
          ]}
        />
      </TintBox>

      {canUpdate ? (
        <ActionForm action={updateIssue} className="gap-6" errorInView>
          <input type="hidden" name="orgSlug" value={slug} />
          <input type="hidden" name="issueId" value={issue.id} />
          <input type="hidden" name="issueWas" value={issueWas} />
          <TintBox heading="h2" title={manager ? t("manageTitle") : t("ownerTitle")} tone="mauve">
            <BoxBody>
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
                        {owners.map((p) => (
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
            </BoxBody>
          </TintBox>
          {recoveryOn ? (
            <RecoveryPanel
              saved={recovery}
              handledByName={recovery ? displayName(everyone, recovery.handled_by) : ""}
            />
          ) : null}
        </ActionForm>
      ) : (
        <Alert tone="info">{t("staffFollowUp")}</Alert>
      )}
      <p className="text-muted-foreground text-sm">{t("disclaimer")}</p>
    </div>
  );
}
