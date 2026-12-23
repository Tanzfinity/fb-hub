import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CheckCircle2, Circle, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ClockPinCard } from "@/modules/time/components/clock-pin-card";
import { Badge } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import {
  addAssignedQualification,
  addCertificate,
  completeAssignedQualification,
  deleteAssignedQualification,
  deleteCertificate,
  saveStaffProfile,
  setStaffSkill,
  toggleOnboardingStep,
} from "@/modules/staff/actions";
import { CertificateBadge } from "@/modules/staff/components/certificate-badge";
import {
  assignedQualificationStatus,
  certificateStatus,
  sortAssignedQualifications,
} from "@/modules/staff/certificates";
import { EMPLOYMENT_TYPES, SKILL_LEVELS } from "@/modules/staff/constants";
import { listTeam } from "@/core/people";
import { staffEmails } from "@/core/staff-emails";
import { HrPanel } from "@/modules/hr/components/hr-panel";
import { StaffDocuments } from "@/modules/hr/components/staff-documents";
import { NewStarterCard } from "@/modules/staff/components/new-starter-card";

const ASSIGNED_TONE = { to_do: "neutral", overdue: "danger", done: "success" } as const;

const QUALIFICATION_TONE = {
  valid: "success",
  expiring: "warning",
  expired: "danger",
  missing: "danger",
} as const;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("staff");
  return { title: t("profileTitle") };
}

export default async function StaffMemberPage({
  params,
}: PageProps<"/app/[orgSlug]/staff/[membershipId]">) {
  const { orgSlug, membershipId } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  if (!uuidSchema.safeParse(membershipId).success) notFound();
  const team = await listTeam(ws);
  const member = team.find((m) => m.membershipId === membershipId);
  // Someone in another department: their records are hidden, so no page of false zeros.
  if (!member?.inReach) notFound();

  const t = await getTranslations("staff");
  const tp = await getTranslations("time.pinCard");
  const manage = can(ws, "staff.manage");
  const slug = ws.organisation.slug;

  const supabase = await createClient();
  const [
    { data: profile },
    { data: steps },
    { data: progress },
    { data: certs },
    { data: skills },
    { data: memberSkills },
    { data: qualificationTypes },
    { data: required },
    { data: assigned },
    emails,
  ] = await Promise.all([
    supabase.from("staff_profiles").select("*").eq("membership_id", membershipId).maybeSingle(),
    supabase
      .from("onboarding_steps")
      .select("id, title")
      .eq("organisation_id", ws.organisation.id)
      .is("archived_at", null)
      .order("position"),
    supabase
      .from("onboarding_progress")
      .select("step_id, completed_at")
      .eq("membership_id", membershipId),
    supabase
      .from("certificates")
      .select("id, name, issuer, issued_on, expires_on, source")
      .eq("membership_id", membershipId)
      .order("expires_on", { ascending: true, nullsFirst: false }),
    supabase
      .from("skills")
      .select("id, name")
      .eq("organisation_id", ws.organisation.id)
      .is("archived_at", null)
      .order("name"),
    supabase.from("staff_skills").select("skill_id, level").eq("membership_id", membershipId),
    supabase
      .from("qualification_types")
      .select("id, name")
      .eq("organisation_id", ws.organisation.id)
      .is("archived_at", null)
      .order("name"),
    supabase
      .rpc("competency_compliance_items", { p_org: ws.organisation.id })
      .eq("membership_id", membershipId)
      .order("qualification_name"),
    supabase
      .from("assigned_qualifications")
      .select("id, name, provider, due_on, notes, certificate_id")
      .eq("membership_id", membershipId)
      .order("created_at")
      .order("id"),
    staffEmails(ws, [membershipId]),
  ]);
  const doneSteps = new Map((progress ?? []).map((p) => [p.step_id, p.completed_at]));
  const levelOf = new Map((memberSkills ?? []).map((s) => [s.skill_id, s.level]));
  const today = londonToday();
  const tq = await getTranslations("competency");
  const certById = new Map((certs ?? []).map((c) => [c.id, c]));
  const toDo = sortAssignedQualifications(assigned ?? [], today);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={can(ws, "staff.view") ? { href: `/app/${slug}/staff`, label: t("title") } : undefined}
        eyebrow={member.roleName}
        title={member.name}
        description={emails.get(membershipId)}
      />

      <Card>
        <CardHeader>
          <CardTitle>{t("details.title")}</CardTitle>
          {manage ? null : <CardDescription>{t("details.readOnly")}</CardDescription>}
        </CardHeader>
        <CardContent>
          {manage ? (
            <ActionForm action={saveStaffProfile} className="group grid gap-4 sm:grid-cols-2">
              <input type="hidden" name="orgSlug" value={slug} />
              <input type="hidden" name="membershipId" value={membershipId} />
              <Field id="jobTitle" label={t("details.jobTitle")}>
                <Input name="jobTitle" maxLength={80} defaultValue={profile?.job_title ?? ""} />
              </Field>
              <Field id="employmentType" label={t("details.employmentType")}>
                <Select name="employmentType" defaultValue={profile?.employment_type ?? ""}>
                  <option value="">—</option>
                  {EMPLOYMENT_TYPES.map((e) => (
                    <option key={e} value={e}>
                      {t(`employmentTypes.${e}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="startDate" label={t("details.startDate")}>
                <Input type="date" name="startDate" defaultValue={profile?.start_date ?? ""} />
              </Field>
              {/* Shown only while "Apprentice" is the chosen type (no script needed). */}
              <div className="hidden group-has-[option[value=apprentice]:checked]:block">
                <Field
                  id="apprenticeshipStart"
                  label={t("details.apprenticeshipStart")}
                  hint={t("details.apprenticeshipStartHint")}
                >
                  <Input
                    type="date"
                    name="apprenticeshipStart"
                    min="1990-01-01"
                    defaultValue={profile?.apprenticeship_start ?? ""}
                  />
                </Field>
              </div>
              <Field id="phone" label={t("details.phone")}>
                <Input type="tel" name="phone" maxLength={30} defaultValue={profile?.phone ?? ""} />
              </Field>
              <div className="sm:col-span-2">
                <Field id="notes" label={t("details.notes")} hint={t("details.notesHint")}>
                  <Textarea name="notes" maxLength={2000} defaultValue={profile?.notes ?? ""} />
                </Field>
              </div>
              <SubmitButton className="self-start">{t("details.save")}</SubmitButton>
            </ActionForm>
          ) : (
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              {[
                [t("details.jobTitle"), profile?.job_title],
                [
                  t("details.employmentType"),
                  profile?.employment_type ? t(`employmentTypes.${profile.employment_type}`) : null,
                ],
                [
                  t("details.startDate"),
                  profile?.start_date ? formatDate(profile.start_date) : null,
                ],
                ...(profile?.employment_type === "apprentice"
                  ? [
                      [
                        t("details.apprenticeshipStart"),
                        profile.apprenticeship_start
                          ? formatDate(profile.apprenticeship_start)
                          : null,
                      ],
                    ]
                  : []),
                [t("details.phone"), profile?.phone],
              ].map(([label, value]) => (
                <div key={label as string}>
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-medium">{value || "—"}</dd>
                </div>
              ))}
            </dl>
          )}
        </CardContent>
      </Card>

      <HrPanel ws={ws} membershipId={membershipId} />
      <StaffDocuments ws={ws} membershipId={membershipId} />
      {can(ws, "staff.new_starters") ? (
        <NewStarterCard ws={ws} member={member} team={team} />
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("onboarding.title")}</CardTitle>
          <CardDescription>
            {steps?.length
              ? t("onboardingProgress", {
                  done: (steps ?? []).filter((s) => doneSteps.has(s.id)).length,
                  total: steps.length,
                })
              : t("onboarding.none")}
          </CardDescription>
        </CardHeader>
        {steps?.length ? (
          <CardContent>
            <ul className="flex flex-col gap-2">
              {steps.map((s) => {
                const done = doneSteps.get(s.id);
                return (
                  <li key={s.id} className="flex items-center gap-3">
                    {done ? (
                      <CheckCircle2 className="text-success size-5 shrink-0" aria-hidden />
                    ) : (
                      <Circle className="text-muted-foreground size-5 shrink-0" aria-hidden />
                    )}
                    <span className="flex-1">
                      {s.title}
                      <span className="sr-only">
                        {" "}
                        ({done ? t("onboarding.complete") : t("onboarding.toDo")})
                      </span>
                      {done ? (
                        <span className="text-muted-foreground block text-xs">
                          {formatDate(done)}
                        </span>
                      ) : null}
                    </span>
                    {manage ? (
                      <ActionForm action={toggleOnboardingStep}>
                        <input type="hidden" name="orgSlug" value={slug} />
                        <input type="hidden" name="membershipId" value={membershipId} />
                        <input type="hidden" name="stepId" value={s.id} />
                        <input type="hidden" name="done" value={done ? "true" : "false"} />
                        <SubmitButton
                          size="sm"
                          variant={done ? "ghost" : "secondary"}
                          aria-label={`${done ? t("onboarding.undo") : t("onboarding.markDone")}: ${s.title}`}
                        >
                          {done ? t("onboarding.undo") : t("onboarding.markDone")}
                        </SubmitButton>
                      </ActionForm>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </CardContent>
        ) : null}
      </Card>

      {ws.enabledModules.has("time_attendance") && can(ws, "time.manage") ? (
        <Card>
          <CardHeader>
            <CardTitle>{tp("title")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ClockPinCard orgSlug={slug} membershipId={membershipId} name={member.name} />
          </CardContent>
        </Card>
      ) : null}

      {required?.length ? (
        <Card>
          <CardHeader>
            <CardTitle>{tq("member.title")}</CardTitle>
            <CardDescription>{tq("member.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-border flex flex-col divide-y">
              {required.map((q) => (
                <li
                  key={q.qualification_type_id}
                  className="flex flex-wrap items-center gap-3 py-3"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-semibold break-words">{q.qualification_name}</span>
                    {q.expires_on ? (
                      <span className="text-muted-foreground text-sm">
                        {tq("member.expires", { date: formatDate(q.expires_on) })}
                      </span>
                    ) : null}
                  </span>
                  <Badge tone={QUALIFICATION_TONE[q.status]}>{tq(`status.${q.status}`)}</Badge>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {manage || toDo.length ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("assigned.title")}</CardTitle>
            <CardDescription>
              {manage ? t("assigned.description") : t("assigned.descriptionSelf")}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            {toDo.length ? (
              <ul className="divide-border flex flex-col divide-y">
                {toDo.map((q) => {
                  const status = assignedQualificationStatus(q, today);
                  const cert = q.certificate_id ? certById.get(q.certificate_id) : undefined;
                  return (
                    <li key={q.id} className="flex flex-col gap-3 py-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="font-semibold break-words">{q.name}</span>
                          <span className="text-muted-foreground text-sm">
                            {[
                              q.provider,
                              q.due_on ? t("assigned.due", { date: formatDate(q.due_on) }) : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                          {cert ? (
                            <span className="text-muted-foreground text-sm">
                              {[
                                t("assigned.doneWith", { name: cert.name }),
                                cert.expires_on
                                  ? t("certificates.expires", {
                                      date: formatDate(cert.expires_on),
                                    })
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          ) : null}
                          {q.notes ? (
                            <span className="text-muted-foreground text-sm break-words whitespace-pre-line">
                              {q.notes}
                            </span>
                          ) : null}
                        </span>
                        <Badge tone={ASSIGNED_TONE[status]}>{t(`assigned.status.${status}`)}</Badge>
                        {manage ? (
                          <ActionForm action={deleteAssignedQualification}>
                            <input type="hidden" name="orgSlug" value={slug} />
                            <input type="hidden" name="assignmentId" value={q.id} />
                            <SubmitButton
                              size="icon"
                              variant="ghost"
                              aria-label={t("assigned.remove", { name: q.name })}
                            >
                              <Trash2 aria-hidden />
                            </SubmitButton>
                          </ActionForm>
                        ) : null}
                      </div>
                      {manage && status !== "done" ? (
                        <details className="border-border rounded-md border">
                          <summary className="cursor-pointer p-3 font-semibold">
                            <span aria-hidden>{t("assigned.addCertificate")}</span>
                            <span className="sr-only">
                              {t("assigned.addCertificateFor", { name: q.name })}
                            </span>
                          </summary>
                          <ActionForm
                            action={completeAssignedQualification}
                            className="grid gap-4 border-t p-4 sm:grid-cols-2"
                          >
                            <input type="hidden" name="orgSlug" value={slug} />
                            <input type="hidden" name="assignmentId" value={q.id} />
                            <Field
                              id={`aq-cert-name-${q.id}`}
                              label={t("assigned.certificateName")}
                              hint={t("assigned.certificateNameHint", { name: q.name })}
                              optionalLabel={t("optional")}
                            >
                              <Input name="name" maxLength={120} />
                            </Field>
                            <Field
                              id={`aq-cert-issuer-${q.id}`}
                              label={t("certificates.issuer")}
                              hint={q.provider ? t("assigned.issuerHint") : undefined}
                              optionalLabel={t("optional")}
                            >
                              <Input name="issuer" maxLength={120} />
                            </Field>
                            <Field
                              id={`aq-cert-issued-${q.id}`}
                              label={t("certificates.issuedOn")}
                              optionalLabel={t("optional")}
                            >
                              <Input type="date" name="issuedOn" />
                            </Field>
                            <Field
                              id={`aq-cert-expires-${q.id}`}
                              label={t("certificates.expiresOn")}
                              optionalLabel={t("optional")}
                            >
                              <Input type="date" name="expiresOn" />
                            </Field>
                            <SubmitButton className="self-start">
                              {t("certificates.save")}
                            </SubmitButton>
                          </ActionForm>
                        </details>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-muted-foreground text-sm">{t("assigned.none")}</p>
            )}
            {manage ? (
              <details className="border-border rounded-md border">
                <summary className="cursor-pointer p-4 font-semibold">{t("assigned.add")}</summary>
                <ActionForm
                  action={addAssignedQualification}
                  className="grid gap-4 border-t p-4 sm:grid-cols-2"
                >
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="membershipId" value={membershipId} />
                  <div className="sm:col-span-2">
                    <Field
                      id="aq-name"
                      label={t("assigned.name")}
                      hint={qualificationTypes?.length ? t("assigned.nameHint") : undefined}
                    >
                      <Input
                        name="name"
                        required={!qualificationTypes?.length}
                        maxLength={120}
                        placeholder={t("assigned.namePlaceholder")}
                      />
                    </Field>
                  </div>
                  {qualificationTypes?.length ? (
                    <div className="sm:col-span-2">
                      <Field
                        id="aq-type"
                        label={tq("member.typeLabel")}
                        hint={tq("member.typeHint")}
                        optionalLabel={t("optional")}
                      >
                        <Select name="qualificationTypeId" defaultValue="">
                          <option value="">{tq("member.noType")}</option>
                          {qualificationTypes.map((qt) => (
                            <option key={qt.id} value={qt.id}>
                              {qt.name}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    </div>
                  ) : null}
                  <Field
                    id="aq-provider"
                    label={t("assigned.provider")}
                    optionalLabel={t("optional")}
                  >
                    <Input name="provider" maxLength={120} />
                  </Field>
                  <Field id="aq-due" label={t("assigned.dueOn")} optionalLabel={t("optional")}>
                    <Input type="date" name="dueOn" min="2000-01-01" max="2100-12-31" />
                  </Field>
                  <div className="sm:col-span-2">
                    <Field id="aq-notes" label={t("assigned.notes")} optionalLabel={t("optional")}>
                      <Textarea name="notes" maxLength={1000} />
                    </Field>
                  </div>
                  <SubmitButton className="self-start">{t("assigned.save")}</SubmitButton>
                </ActionForm>
              </details>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("certificates.title")}</CardTitle>
          <CardDescription>{t("certificates.description")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {certs?.length ? (
            <ul className="divide-border flex flex-col divide-y">
              {certs.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-3 py-3">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-semibold">{c.name}</span>
                    <span className="text-muted-foreground text-sm">
                      {[
                        c.issuer,
                        c.issued_on
                          ? t("certificates.issued", { date: formatDate(c.issued_on) })
                          : null,
                        c.expires_on
                          ? t("certificates.expires", { date: formatDate(c.expires_on) })
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <CertificateBadge status={certificateStatus(c.expires_on, today)} />
                  {manage && c.source === "manual" ? (
                    <ActionForm action={deleteCertificate}>
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="certificateId" value={c.id} />
                      <SubmitButton
                        size="icon"
                        variant="ghost"
                        aria-label={t("certificates.remove", { name: c.name })}
                      >
                        <Trash2 aria-hidden />
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">{t("certificates.none")}</p>
          )}
          {manage ? (
            <details className="border-border rounded-md border">
              <summary className="cursor-pointer p-4 font-semibold">
                {t("certificates.add")}
              </summary>
              <ActionForm
                action={addCertificate}
                className="grid gap-4 border-t p-4 sm:grid-cols-2"
              >
                <input type="hidden" name="orgSlug" value={slug} />
                <input type="hidden" name="membershipId" value={membershipId} />
                <div className="sm:col-span-2">
                  <Field id="cert-name" label={t("certificates.name")}>
                    <Input
                      name="name"
                      required
                      minLength={2}
                      maxLength={120}
                      placeholder={t("certificates.namePlaceholder")}
                    />
                  </Field>
                </div>
                <Field
                  id="cert-issuer"
                  label={t("certificates.issuer")}
                  optionalLabel={t("optional")}
                >
                  <Input name="issuer" maxLength={120} />
                </Field>
                {qualificationTypes?.length ? (
                  <Field
                    id="cert-type"
                    label={tq("member.typeLabel")}
                    hint={tq("member.typeHint")}
                    optionalLabel={t("optional")}
                  >
                    <Select name="qualificationTypeId" defaultValue="">
                      <option value="">{tq("member.noType")}</option>
                      {qualificationTypes.map((q) => (
                        <option key={q.id} value={q.id}>
                          {q.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ) : (
                  <span className="hidden sm:block" />
                )}
                <Field
                  id="cert-issued"
                  label={t("certificates.issuedOn")}
                  optionalLabel={t("optional")}
                >
                  <Input type="date" name="issuedOn" />
                </Field>
                <Field
                  id="cert-expires"
                  label={t("certificates.expiresOn")}
                  optionalLabel={t("optional")}
                >
                  <Input type="date" name="expiresOn" />
                </Field>
                <SubmitButton className="self-start">{t("certificates.save")}</SubmitButton>
              </ActionForm>
            </details>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("skills.title")}</CardTitle>
        </CardHeader>
        <CardContent>
          {skills?.length ? (
            <ul className="divide-border flex flex-col divide-y">
              {skills.map((s) => {
                const level = levelOf.get(s.id);
                return (
                  <li key={s.id} className="flex flex-wrap items-center gap-3 py-3">
                    <span className="flex-1 font-medium">{s.name}</span>
                    {manage ? (
                      <ActionForm action={setStaffSkill} className="flex-row items-center gap-2">
                        <input type="hidden" name="orgSlug" value={slug} />
                        <input type="hidden" name="membershipId" value={membershipId} />
                        <input type="hidden" name="skillId" value={s.id} />
                        <Select
                          name="level"
                          defaultValue={level ?? "none"}
                          aria-label={t("skills.levelFor", { skill: s.name })}
                          className="w-40"
                        >
                          <option value="none">{t("skills.levels.none")}</option>
                          {SKILL_LEVELS.map((l) => (
                            <option key={l} value={l}>
                              {t(`skills.levels.${l}`)}
                            </option>
                          ))}
                        </Select>
                        <SubmitButton
                          size="sm"
                          variant="secondary"
                          aria-label={`${t("skills.save")}: ${s.name}`}
                        >
                          {t("skills.save")}
                        </SubmitButton>
                      </ActionForm>
                    ) : (
                      <Badge
                        tone={
                          level === "trainer"
                            ? "accent"
                            : level === "competent"
                              ? "success"
                              : "neutral"
                        }
                      >
                        {t(`skills.levels.${level ?? "none"}`)}
                      </Badge>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">{t("skills.none")}</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
