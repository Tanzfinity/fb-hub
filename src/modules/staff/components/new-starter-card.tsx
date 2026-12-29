import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { Field, Select, Textarea } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { LoadProblem } from "@/components/load-problem";
import type { Workspace } from "@/core/tenancy";
import type { TeamMember } from "@/core/people";
import { formatDate, londonToday } from "@/core/time";
import { recordNewStarterCheckin, setNewStarterBuddy } from "../new-starter-actions";
import { CHECKIN_DAYS, RATINGS, checkinDue, signsByPerson, type Rating } from "../new-starters";

const RATING_TONE = { good: "success", some_concerns: "warning", worried: "danger" } as const;

/**
 * First 90 days on a person's page, for managers with staff.new_starters: buddy, the four
 * check-ins and the facts-only signs. Shown only while the database lists the person as a new
 * starter (started up to 120 days ago or starting later) and never on the manager's own page.
 */
export async function NewStarterCard({
  ws,
  member,
  team,
}: {
  ws: Workspace;
  member: TeamMember;
  team: TeamMember[];
}) {
  if (member.membershipId === ws.membershipId) return null;
  const supabase = await createClient();
  const orgId = ws.organisation.id;
  const [
    { data: starters, error },
    { data: signRows, error: signsError },
    { data: checkins, error: checkinsError },
  ] = await Promise.all([
    supabase.rpc("ns_new_starters", { p_org: orgId }).eq("membership_id", member.membershipId),
    supabase.rpc("ns_signs", { p_org: orgId }).eq("membership_id", member.membershipId),
    supabase
      .from("ns_checkins")
      .select("day, rating, note, done_at")
      .eq("membership_id", member.membershipId)
      .order("day"),
  ]);
  if (error || signsError || checkinsError) return <LoadProblem part="part" />;
  const plan = starters?.[0];
  if (!plan) return null;

  const t = await getTranslations("staff.newStarters");
  const slug = ws.organisation.slug;
  const today = londonToday();
  const started = plan.starts_on <= today;
  const signs = signsByPerson(signRows ?? []).get(member.membershipId) ?? [];
  const doneByDay = new Map((checkins ?? []).map((c) => [c.day, c]));
  const sites = new Set(member.locationIds);
  const buddies = team.filter(
    (m) => m.membershipId !== member.membershipId && m.locationIds.some((l) => sites.has(l)),
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("cardTitle")}</CardTitle>
        <CardDescription>
          {started
            ? t("startedOn", { date: formatDate(plan.starts_on) })
            : t("startsOn", { date: formatDate(plan.starts_on) })}{" "}
          {t("cardHint")}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <ActionForm action={setNewStarterBuddy} className="sm:flex-row sm:items-end">
          <input type="hidden" name="orgSlug" value={slug} />
          <input type="hidden" name="membershipId" value={member.membershipId} />
          <div className="sm:flex-1">
            <Field id="ns-buddy" label={t("buddy")} hint={t("buddyHint")}>
              <Select name="buddyId" defaultValue={plan.buddy_membership_id ?? ""}>
                <option value="">{t("noBuddy")}</option>
                {buddies.map((b) => (
                  <option key={b.membershipId} value={b.membershipId}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <SubmitButton variant="secondary">{t("saveBuddy")}</SubmitButton>
        </ActionForm>

        <section aria-labelledby="ns-signs" className="flex flex-col gap-2">
          <h3 id="ns-signs" className="font-semibold">
            {t("signsTitle")}
          </h3>
          {signs.length ? (
            <ul className="flex flex-wrap gap-x-5 gap-y-1">
              {signs.map((s) => (
                <li key={s.sign}>
                  <Badge tone="warning">{t(`signs.${s.sign}`, { n: s.n })}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">{t("noSigns")}</p>
          )}
          <p className="text-muted-foreground text-sm">{t("signsNote")}</p>
        </section>

        <section aria-labelledby="ns-checkins" className="flex flex-col gap-2">
          <h3 id="ns-checkins" className="font-semibold">
            {t("checkinsTitle")}
          </h3>
          <ol className="divide-border flex flex-col divide-y">
            {CHECKIN_DAYS.map((day) => {
              const done = doneByDay.get(day);
              const dueOn = checkinDue(plan.starts_on, day);
              const rating = done?.rating as Rating | undefined;
              return (
                <li key={day} className="flex flex-col gap-1 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{t("dayLabel", { day })}</span>
                    <span className="text-muted-foreground text-sm">
                      {t("dueOn", { date: formatDate(dueOn) })}
                    </span>
                    {rating ? (
                      <Badge tone={RATING_TONE[rating]}>{t(`ratings.${rating}`)}</Badge>
                    ) : dueOn < today ? (
                      <Badge tone="danger">{t("overdue")}</Badge>
                    ) : null}
                  </div>
                  {done?.note ? <p className="text-sm break-words">{done.note}</p> : null}
                  {started ? (
                    <details className="group">
                      <summary className="text-accent-text inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold hover:underline">
                        {done ? t("change") : t("record")}
                      </summary>
                      <ActionForm action={recordNewStarterCheckin} className="mt-1 mb-2">
                        <input type="hidden" name="orgSlug" value={slug} />
                        <input type="hidden" name="membershipId" value={member.membershipId} />
                        <input type="hidden" name="day" value={day} />
                        <Field id={`ns-rating-${day}`} label={t("rating")}>
                          <Select name="rating" defaultValue={rating ?? "good"}>
                            {RATINGS.map((r) => (
                              <option key={r} value={r}>
                                {t(`ratings.${r}`)}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <Field id={`ns-note-${day}`} label={t("note")} hint={t("noteHint")}>
                          <Textarea name="note" maxLength={500} defaultValue={done?.note ?? ""} />
                        </Field>
                        <SubmitButton variant="secondary">{t("saveCheckin")}</SubmitButton>
                      </ActionForm>
                    </details>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>
      </CardContent>
    </Card>
  );
}
