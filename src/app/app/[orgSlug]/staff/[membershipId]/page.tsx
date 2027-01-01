import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { LinkTabs } from "@/components/ui/link-tabs";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ClockPinCard } from "@/modules/time/components/clock-pin-card";
import { Badge } from "@/components/ui/feedback";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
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
import { GrowingSection } from "@/modules/staff/growing/components/growing-section";
import { listTeam } from "@/core/people";
import { staffEmails } from "@/core/staff-emails";
import { HrPanel } from "@/modules/hr/components/hr-panel";
import { StaffDocuments } from "@/modules/hr/components/staff-documents";
import { StarterBox } from "@/modules/hr/starter/starter-box";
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
  searchParams,
}: PageProps<"/app/[orgSlug]/staff/[membershipId]">) {
  const { orgSlug, membershipId } = await params;
  const sp = await searchParams;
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
    loaded(
      supabase.from("staff_profiles").select("*").eq("membership_id", membershipId).maybeSingle(),
    ),
    loaded(
      supabase
        .from("onboarding_steps")
        .select("id, title")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null)
        .order("position"),
    ),
    loaded(
      supabase
        .from("onboarding_progress")
        .select("step_id, completed_at")
        .eq("membership_id", membershipId),
    ),
    loaded(
      supabase
        .from("certificates")
        .select("id, name, issuer, issued_on, expires_on, source")
        .eq("membership_id", membershipId)
        .order("expires_on", { ascending: true, nullsFirst: false }),
    ),
    loaded(
      supabase
        .from("skills")
        .select("id, name")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null)
        .order("name"),
    ),
    loaded(
      supabase.from("staff_skills").select("skill_id, level").eq("membership_id", membershipId),
    ),
    loaded(
      supabase
        .from("qualification_types")
        .select("id, name")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null)
        .order("name"),
    ),
    loaded(
      supabase
        .rpc("competency_compliance_items", { p_org: ws.organisation.id })
        .eq("membership_id", membershipId)
        .order("qualification_name"),
    ),
    loaded(
      supabase
        .from("assigned_qualifications")
        .select("id, name, provider, due_on, notes, certificate_id")
        .eq("membership_id", membershipId)
        .order("created_at")
        .order("id"),
    ),
    staffEmails(ws, [membershipId]),
  ]);
  const doneSteps = new Map((progress ?? []).map((p) => [p.step_id, p.completed_at]));
  const levelOf = new Map((memberSkills ?? []).map((s) => [s.skill_id, s.level]));
  const today = londonToday();
  const tq = await getTranslations("competency");
  const certById = new Map((certs ?? []).map((c) => [c.id, c]));
  const toDo = sortAssignedQualifications(assigned ?? [], today);

  // The same people as HrPanel and StaffDocuments: the person, HR and pay managers.
  const seesHr =
    ws.enabledModules.has("hr_pay") &&
    (membershipId === ws.membershipId || can(ws, "hr.view") || can(ws, "pay.manage"));
  // Goals and one-to-ones: managers and HR here; the person has them under "For me".
  const seesGrowing =
    ws.enabledModules.has("hr_pay") &&
    membershipId !== ws.membershipId &&
    (can(ws, "staff.reviews") || can(ws, "hr.view"));
  const tabs = [
    ["details", t("profileTabs.details")],
    ["onboarding", t("profileTabs.onboarding")],
    ["qualifications", t("profileTabs.qualifications")],
    ...(seesGrowing ? [["growing", t("profileTabs.growing")]] : []),
    ...(seesHr ? [["pay", t("profileTabs.pay")]] : []),
  ] as [string, string][];
  const tab = tabs.find(([k]) => k === sp.tab)?.[0] ?? "details";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={can(ws, "staff.view") ? { href: `/app/${slug}/staff`, label: t("title") } : undefined}
        title={member.name}
        description={[member.roleName, emails.get(membershipId)].filter(Boolean).join(" · ")}
      />
      <LinkTabs
        label={member.name}
        tabs={tabs.map(([k, label]) => ({
          href: `/app/${slug}/staff/${membershipId}?tab=${k}`,
          label,
          active: k === tab,
        }))}
      />

      {tab === "details" ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{t("details.title")}</CardTitle>
              {manage ? null : <CardDescription>{t("details.readOnly")}</CardDescription>}
            </CardHeader>
            <CardContent>
              {manage ? (
                <ActionForm
                  action={saveStaffProfile}
                  className="group grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
                >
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
                    <Input
                      type="tel"
                      name="phone"
                      maxLength={30}
                      defaultValue={profile?.phone ?? ""}
                    />
                  </Field>
                  <div className="sm:col-span-full">
                    <Field id="notes" label={t("details.notes")} hint={t("details.notesHint")}>
                      <Textarea name="notes" maxLength={2000} defaultValue={profile?.notes ?? ""} />
                    </Field>
                  </div>
                  <SubmitButton className="self-start">{t("details.save")}</SubmitButton>
                </ActionForm>
              ) : (
                <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                  {[
                    [t("details.jobTitle"), profile?.job_title],
                    [
                      t("details.employmentType"),
                      profile?.employment_type
                        ? t(`employmentTypes.${profile.employment_type}`)
                        : null,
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

          {/* The same dates form as Settings, People; the database decides whose dates may be set. */}
          {can(ws, "people.manage") && membershipId !== ws.membershipId ? (
            <ListRows label={t("leaving.profileLink")}>
              <ListRow
                href={`/app/${slug}/staff/joiners-leavers?person=${membershipId}#dates`}
                title={t("leaving.profileLink")}
                meta={t("leaving.profileHint")}
                fullTitle
              />
            </ListRows>
          ) : null}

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
        </>
      ) : null}

      {tab === "onboarding" ? (
        <>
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
                <ul className="divide-border flex flex-col divide-y">
                  {steps.map((s) => {
                    const done = doneSteps.get(s.id);
                    return (
                      <li key={s.id} className="flex min-h-11 items-center gap-3 py-1">
                        <span className="flex-1">
                          {s.title}
                          {done ? (
                            <span className="text-muted-foreground block text-sm">
                              {formatDate(done)}
                            </span>
                          ) : null}
                        </span>
                        <span className={done ? "text-muted-foreground" : "font-bold"}>
                          {done ? t("assigned.status.done") : t("assigned.status.to_do")}
                        </span>
                        {manage ? (
                          <ActionForm action={toggleOnboardingStep}>
                            <input type="hidden" name="orgSlug" value={slug} />
                            <input type="hidden" name="membershipId" value={membershipId} />
                            <input type="hidden" name="stepId" value={s.id} />
                            <input type="hidden" name="done" value={done ? "true" : "false"} />
                            <SubmitButton
                              size="md"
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

          {can(ws, "staff.new_starters") ? (
            <NewStarterCard ws={ws} member={member} team={team} />
          ) : null}
        </>
      ) : null}

      {tab === "qualifications" ? (
        <>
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
                      className="flex flex-wrap items-center gap-3 py-2"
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
                        <li key={q.id} className="flex flex-col gap-3 py-2">
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="flex min-w-0 flex-1 basis-48 flex-col">
                              <span className="font-semibold break-words">{q.name}</span>
                              <span className="text-muted-foreground text-sm">
                                {[
                                  q.provider,
                                  q.due_on
                                    ? t("assigned.due", { date: formatDate(q.due_on) })
                                    : null,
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
                            <Badge tone={ASSIGNED_TONE[status]}>
                              {t(`assigned.status.${status}`)}
                            </Badge>
                            {manage ? (
                              <ActionForm action={deleteAssignedQualification}>
                                <input type="hidden" name="orgSlug" value={slug} />
                                <input type="hidden" name="assignmentId" value={q.id} />
                                <SubmitButton
                                  size="md"
                                  variant="ghost"
                                  aria-label={t("assigned.remove", { name: q.name })}
                                >
                                  {t("skills.removeButton")}
                                </SubmitButton>
                              </ActionForm>
                            ) : null}
                          </div>
                          {manage && status !== "done" ? (
                            <details>
                              <summary className="text-accent-text inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold hover:underline">
                                <span aria-hidden>{t("assigned.addCertificate")}</span>
                                <span className="sr-only">
                                  {t("assigned.addCertificateFor", { name: q.name })}
                                </span>
                              </summary>
                              <ActionForm
                                action={completeAssignedQualification}
                                className="grid gap-4 pt-2 sm:grid-cols-2"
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
                  <details>
                    <summary className="text-accent-text inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold hover:underline">
                      {t("assigned.add")}
                    </summary>
                    <ActionForm
                      action={addAssignedQualification}
                      className="grid gap-4 pt-2 sm:grid-cols-2"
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
                        <Field
                          id="aq-notes"
                          label={t("assigned.notes")}
                          optionalLabel={t("optional")}
                        >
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
                    <li key={c.id} className="flex flex-wrap items-center gap-3 py-2">
                      <span className="flex min-w-0 flex-1 basis-48 flex-col">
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
                            size="md"
                            variant="ghost"
                            aria-label={t("certificates.remove", { name: c.name })}
                          >
                            {t("skills.removeButton")}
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
                <details>
                  <summary className="text-accent-text inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold hover:underline">
                    {t("certificates.add")}
                  </summary>
                  <ActionForm action={addCertificate} className="grid gap-4 pt-2 sm:grid-cols-2">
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
                      <li key={s.id} className="flex flex-wrap items-center gap-3 py-2">
                        <span className="flex-1 font-medium">{s.name}</span>
                        {manage ? (
                          <ActionForm
                            action={setStaffSkill}
                            className="flex-row items-center gap-2"
                          >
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
                              size="md"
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
        </>
      ) : null}

      {tab === "growing" ? (
        <GrowingSection
          ws={ws}
          person={membershipId}
          next={`/app/${slug}/staff/${membershipId}?tab=growing`}
        />
      ) : null}

      {tab === "pay" ? (
        <>
          <StarterBox ws={ws} membershipId={membershipId} />
          <HrPanel ws={ws} membershipId={membershipId} />
          <StaffDocuments ws={ws} membershipId={membershipId} />
        </>
      ) : null}
    </div>
  );
}
