import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CheckCircle2, Circle, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import {
  addCertificate,
  deleteCertificate,
  saveStaffProfile,
  setStaffSkill,
  toggleOnboardingStep,
} from "@/modules/staff/actions";
import { CertificateBadge } from "@/modules/staff/components/certificate-badge";
import { certificateStatus } from "@/modules/staff/certificates";
import { EMPLOYMENT_TYPES, SKILL_LEVELS } from "@/modules/staff/constants";
import { listTeam } from "@/core/people";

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
  if (!member) notFound();

  const t = await getTranslations("staff");
  const isSelf = membershipId === ws.membershipId;
  const manage = can(ws, "staff.manage");
  const slug = ws.organisation.slug;
  const training = ws.enabledModules.has("training");

  const supabase = await createClient();
  const [
    { data: profile },
    { data: steps },
    { data: progress },
    { data: certs },
    { data: skills },
    { data: memberSkills },
    { data: assignments },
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
    training
      ? supabase
          .from("training_assignments")
          .select("id, course_id, status, due_on, score, completed_at")
          .eq("membership_id", membershipId)
          .neq("status", "cancelled")
          .order("assigned_at", { ascending: false })
          .limit(20)
      : Promise.resolve({ data: [] as never[] }),
  ]);
  const courseIds = [...new Set((assignments ?? []).map((a) => a.course_id))];
  const { data: courses } = courseIds.length
    ? await supabase.from("courses").select("id, title").in("id", courseIds)
    : { data: [] as { id: string; title: string }[] };
  const courseTitle = new Map((courses ?? []).map((c) => [c.id, c.title]));
  const doneSteps = new Map((progress ?? []).map((p) => [p.step_id, p.completed_at]));
  const levelOf = new Map((memberSkills ?? []).map((s) => [s.skill_id, s.level]));
  const today = londonToday();

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={can(ws, "staff.view") ? { href: `/app/${slug}/staff`, label: t("title") } : undefined}
        eyebrow={member.roleName}
        title={member.name}
        description={member.email ?? undefined}
      />

      <Card>
        <CardHeader>
          <CardTitle>{t("details.title")}</CardTitle>
          {manage ? null : <CardDescription>{t("details.readOnly")}</CardDescription>}
        </CardHeader>
        <CardContent>
          {manage ? (
            <ActionForm action={saveStaffProfile} className="grid gap-4 sm:grid-cols-2">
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
                        c.source === "manual" ? c.issuer : null,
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
                  {c.source === "training" ? (
                    <Badge tone="info">{t("certificates.fromTraining")}</Badge>
                  ) : null}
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
                <span className="hidden sm:block" />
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

      {training ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("training.title")}</CardTitle>
          </CardHeader>
          <CardContent>
            {assignments?.length ? (
              <ul className="divide-border flex flex-col divide-y">
                {assignments.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-3 py-3">
                    {isSelf && a.status === "assigned" ? (
                      <Link
                        href={`/app/${slug}/training/assignments/${a.id}`}
                        className="text-primary flex-1 font-medium hover:underline"
                      >
                        {courseTitle.get(a.course_id)}
                      </Link>
                    ) : (
                      <span className="flex-1 font-medium">{courseTitle.get(a.course_id)}</span>
                    )}
                    {a.status === "completed" ? (
                      <Badge tone="success">
                        {t("training.completed", {
                          date: formatDate(a.completed_at!),
                          score: a.score ?? 0,
                        })}
                      </Badge>
                    ) : (
                      <Badge tone={a.due_on && a.due_on < today ? "danger" : "info"}>
                        {a.due_on
                          ? t("training.due", { date: formatDate(a.due_on) })
                          : t("training.open")}
                      </Badge>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground text-sm">{t("training.none")}</p>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
