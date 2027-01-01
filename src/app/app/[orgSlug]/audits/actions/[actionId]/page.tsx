import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { LoadProblem } from "@/components/load-problem";
import { loaded } from "@/lib/supabase/loaded";
import { displayName, listPeople, listPeopleEver, withCurrent } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, londonToday } from "@/core/time";
import { canChangeAudit } from "@/modules/audits/access";
import { manageAction, setActionStatus } from "@/modules/audits/actions";
import { ActionDoneForm } from "@/modules/audits/components/action-done-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("audits");
  return { title: t("actionsTitle") };
}

export default async function AuditActionPage({
  params,
}: PageProps<"/app/[orgSlug]/audits/actions/[actionId]">) {
  const { orgSlug, actionId } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "audits");
  if (!uuidSchema.safeParse(actionId).success) notFound();
  const t = await getTranslations("audits");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/audits`;

  const supabase = await createClient();
  const { data: action } = await loaded(
    supabase
      .from("au_actions")
      .select("*")
      .eq("id", actionId)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle(),
  );
  if (!action) notFound();

  const [
    { data: question },
    { data: run },
    { data: location },
    people,
    everyone,
    photo,
    failPhoto,
  ] = await Promise.all([
    loaded(
      supabase
        .from("au_questions")
        .select("section, label, guidance")
        .eq("id", action.question_id)
        .maybeSingle(),
    ),
    // Only visible to people who can see the audit itself.
    loaded(
      supabase
        .from("au_runs")
        .select("id, template_id, submitted_at, started_by")
        .eq("id", action.run_id)
        .maybeSingle(),
    ),
    loaded(supabase.from("locations").select("name").eq("id", action.location_id).maybeSingle()),
    listPeople(ws),
    listPeopleEver(ws),
    action.photo_path
      ? supabase.storage.from("audit-photos").createSignedUrl(action.photo_path, 600)
      : Promise.resolve({ data: null }),
    supabase
      .from("au_answers")
      .select("photo_path")
      .eq("run_id", action.run_id)
      .eq("question_id", action.question_id)
      .order("answered_at", { ascending: false })
      .order("received_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const failPhotoUrl = failPhoto.data?.photo_path
    ? (await supabase.storage.from("audit-photos").createSignedUrl(failPhoto.data.photo_path, 600))
        .data?.signedUrl
    : null;
  const { data: template } = run
    ? await loaded(
        supabase.from("au_templates").select("name").eq("id", run.template_id).maybeSingle(),
      )
    : { data: null };

  const manager = canChangeAudit(ws, action.location_id, run?.started_by ?? null);
  // Holds the permission, but this is another team's audit.
  const notYours = can(ws, "audits.manage") && !manager;
  const owner = action.assigned_to === ws.user.id;
  const open = action.status === "open";
  const overdue = open && action.due_on < londonToday();
  const who = (id: string | null) => displayName(everyone, id) || t("someone");
  const owners = await withCurrent(ws, people, action.assigned_to);
  const fixUrl = photo.data?.signedUrl ?? null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `${base}/actions`, label: t("actionsTitle") }}
        title={action.title}
        eyebrow={[
          location?.name,
          question?.section,
          t("action.byline", { name: who(action.assigned_to), date: formatDate(action.due_on) }),
        ]
          .filter(Boolean)
          .join(" · ")}
      />

      {notYours ? (
        <Alert tone="info">{t(open && owner ? "notYours.owned" : "notYours.action")}</Alert>
      ) : null}

      <TintBox
        heading="h2"
        tone="peach"
        title={t("action.found")}
        count={
          <>
            {overdue ? (
              <span className="font-bold text-(--danger-text)">{t("overdue")}</span>
            ) : (
              t(`actionStatuses.${action.status}`)
            )}
            {action.critical ? ` · ${t("critical")}` : null}
          </>
        }
      >
        <BoxBody>
          {question?.label && question.label !== action.title ? (
            <p className="font-medium">{question.label}</p>
          ) : null}
          {action.details ? (
            <p className="whitespace-pre-wrap">{action.details}</p>
          ) : (
            <p className="text-muted-foreground text-sm">{t("action.noDetails")}</p>
          )}
          {question?.guidance ? (
            <p className="text-muted-foreground text-sm">{question.guidance}</p>
          ) : null}
          {failPhotoUrl ? (
            <a href={failPhotoUrl} target="_blank" rel="noreferrer" className="self-start">
              {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
              <img
                src={failPhotoUrl}
                alt={t("action.failPhotoAlt", { title: action.title })}
                className="border-border max-h-72 rounded-md border object-contain"
              />
            </a>
          ) : failPhoto.data?.photo_path ? (
            <LoadProblem part="photo" />
          ) : null}
          {run ? (
            <Link
              className="text-accent-text inline-flex min-h-11 items-center self-start font-semibold hover:underline sm:min-h-0"
              href={`${base}/runs/${run.id}`}
            >
              {t("action.fromAudit", {
                name: template?.name ?? t("title"),
                date: formatDate(run.submitted_at?.slice(0, 10)),
              })}
            </Link>
          ) : null}
        </BoxBody>
      </TintBox>

      {!open ? (
        <TintBox heading="h2" tone="mauve" title={t(`actionStatuses.${action.status}`)}>
          <BoxBody>
            <p className="text-sm">
              {t("action.closedBy", {
                name: who(action.closed_by),
                time: formatDateTime(action.closed_at),
              })}
            </p>
            {action.closed_note ? (
              <p className="whitespace-pre-wrap">{action.closed_note}</p>
            ) : null}
            {fixUrl ? (
              <a href={fixUrl} target="_blank" rel="noreferrer" className="self-start">
                {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
                <img
                  src={fixUrl}
                  alt={t("action.fixPhotoAlt", { title: action.title })}
                  className="border-border max-h-72 rounded-md border object-contain"
                />
              </a>
            ) : null}
            {manager ? (
              <ActionForm action={setActionStatus}>
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="actionId" value={action.id} />
                <input type="hidden" name="status" value="open" />
                <SubmitButton variant="secondary" className="self-start">
                  {t("action.reopen")}
                </SubmitButton>
              </ActionForm>
            ) : null}
          </BoxBody>
        </TintBox>
      ) : null}

      {open && (owner || manager) ? (
        <TintBox heading="h2" tone="mauve" title={t("action.doneTitle")}>
          <BoxBody>
            <ActionDoneForm
              orgSlug={slug}
              orgId={ws.organisation.id}
              userId={ws.user.id}
              actionId={action.id}
            />
          </BoxBody>
          {manager ? (
            <OpenRows>
              <OpenRow title={t("action.manageTitle")}>
                <ActionForm action={manageAction}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="actionId" value={action.id} />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="action-owner">{t("action.owner")}</Label>
                      <Select
                        id="action-owner"
                        name="assignedTo"
                        defaultValue={action.assigned_to ?? ""}
                        required
                      >
                        {action.assigned_to ? null : (
                          <option value="">{t("action.chooseOwner")}</option>
                        )}
                        {owners.map((p) => (
                          <option key={p.userId} value={p.userId}>
                            {p.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="action-due">{t("action.due")}</Label>
                      <Input
                        id="action-due"
                        name="dueOn"
                        type="date"
                        required
                        defaultValue={action.due_on}
                      />
                    </div>
                  </div>
                  <SubmitButton variant="secondary" className="self-start">
                    {t("action.save")}
                  </SubmitButton>
                </ActionForm>
              </OpenRow>
              <OpenRow title={t("action.cancel")}>
                <ActionForm action={setActionStatus}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="actionId" value={action.id} />
                  <input type="hidden" name="status" value="cancelled" />
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="action-cancel-note">{t("action.cancelReason")}</Label>
                    <Textarea
                      id="action-cancel-note"
                      name="note"
                      rows={2}
                      required
                      minLength={3}
                      maxLength={2000}
                    />
                  </div>
                  <SubmitButton variant="secondary" className="self-start">
                    {t("action.cancel")}
                  </SubmitButton>
                </ActionForm>
              </OpenRow>
            </OpenRows>
          ) : null}
        </TintBox>
      ) : null}
    </div>
  );
}
