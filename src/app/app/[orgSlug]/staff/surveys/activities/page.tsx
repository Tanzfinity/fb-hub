import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { ClientIdField } from "@/components/forms/client-id-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { getCurrentProperty } from "@/core/properties";
import { can } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { addDays, londonToday } from "@/core/time";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { getHrWorkspace } from "@/modules/hr/access";
import { postActivity } from "@/modules/hr/listening/actions";
import { ActivityRows } from "@/modules/hr/listening/components/activity-rows";
import { ListeningHeader, PartOff } from "@/modules/hr/listening/components/listening-header";
import type { Activity, Parts } from "@/modules/hr/listening/shared";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.listening.titles");
  return { title: t("activities") };
}

/** HR posts what is coming up for a property or everybody, and sees how many are coming, not who. */
export default async function ActivitiesPage({
  params,
}: PageProps<"/app/[orgSlug]/staff/surveys/activities">) {
  const { orgSlug } = await params;
  const ws = await getHrWorkspace(orgSlug);
  const t = await getTranslations("hr.listening.activities");
  const slug = ws.organisation.slug;
  const header = <ListeningHeader ws={ws} page="activities" />;
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        {header}
        <MfaRequired next={`/app/${slug}/staff/surveys/activities`} />
      </div>
    );
  const supabase = await createClient();
  const org = { p_org: ws.organisation.id };
  const [{ data: parts }, { properties }] = await Promise.all([
    loaded(supabase.rpc("hr_listening", org)),
    getCurrentProperty(ws),
  ]);
  if (!(parts as unknown as Parts).activities)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <PartOff slug={slug} />
      </div>
    );
  const { data } = await loaded(supabase.rpc("hr_activities", org));
  const { coming } = data as unknown as { coming: Activity[] };
  const all = can(ws, "locations.access_all");
  const today = londonToday();
  return (
    <div className="flex flex-col gap-6">
      {header}
      <TintBox heading="h2" tone="peach" title={t("new")}>
        <OpenRows>
          <OpenRow title={t("post")} meta={t("postHint")}>
            <ActionForm action={postActivity} className="md:max-w-3xl">
              <input type="hidden" name="orgSlug" value={slug} />
              <ClientIdField />
              <div className="grid gap-4 md:grid-cols-2">
                <Field id="activity-title" label={t("name")}>
                  <Input
                    name="title"
                    required
                    minLength={2}
                    maxLength={80}
                    placeholder={t("namePlaceholder")}
                  />
                </Field>
                <Field id="activity-who" label={t("who")}>
                  <Select name="place" defaultValue={all ? "" : properties[0]?.id}>
                    {all ? <option value="">{t("everybody")}</option> : null}
                    {properties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="activity-day" label={t("day")}>
                  <Input name="on" type="date" required min={today} max={addDays(today, 365)} />
                </Field>
                <Field id="activity-time" label={t("time")}>
                  <Input name="at" type="time" />
                </Field>
              </div>
              <Field id="activity-where" label={t("where")}>
                <Input name="where" maxLength={120} />
              </Field>
              <Field id="activity-details" label={t("details")}>
                <Textarea name="details" rows={2} maxLength={500} />
              </Field>
              <SubmitButton className="self-start max-md:w-full">{t("send")}</SubmitButton>
            </ActionForm>
          </OpenRow>
        </OpenRows>
      </TintBox>
      <TintBox heading="h2" tone="cream" title={t("comingUp")} count={coming.length}>
        {coming.length ? (
          <ActivityRows slug={slug} activities={coming} hr />
        ) : (
          <BoxBody className="text-muted-foreground">{t("none")}</BoxBody>
        )}
      </TintBox>
    </div>
  );
}
