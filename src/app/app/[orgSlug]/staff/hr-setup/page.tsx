import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { ActionRow, BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { byName } from "@/core/people-search";
import { listTeam } from "@/core/people";
import { isShowcase } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { getHrWorkspace } from "@/modules/hr/access";
import { HrConnectionsLink } from "@/modules/hr/partners/components/hr-connections-link";
import { holdRecords, releaseHold } from "@/modules/hr/setup/actions";
import { HiringForm, type HiringSettings } from "@/modules/hr/setup/components/hiring-form";
import { KeepForm } from "@/modules/hr/setup/components/keep-form";
import { SafeForm, type SafeSettings } from "@/modules/hr/setup/components/safe-form";
import {
  GrowingChoicesBox,
  type GrowingChoices,
} from "@/modules/staff/growing/components/choices-form";
import { PayForm } from "@/modules/hr/setup/components/pay-form";
import { SecondOff, type SecondOffState } from "@/modules/hr/setup/components/second-off";
import {
  ListeningSetup,
  type ListeningSettings,
} from "@/modules/hr/listening/components/listening-setup";
import type { Parts } from "@/modules/hr/listening/shared";
import { KEEP_BUILT, type KeepKind, type KeepRule } from "@/modules/hr/setup/keep";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.setup");
  return { title: t("title") };
}

type Setup = {
  version: number;
  can_edit: boolean;
  retention: KeepRule[];
  settings: GrowingChoices &
    SafeSettings &
    ListeningSettings &
    HiringSettings & {
      pay_second_person: boolean;
      tips_by: string | null;
      tips_way: string | null;
    };
  positions: { id: string; name: string }[];
  speak_up_on: boolean;
  people: { membership_id: string; name: string }[];
  /** Switching an approval off: who can confirm, and the question that waits. */
  second_off: SecondOffState;
  vacancy_off: SecondOffState;
};
type Hold = {
  id: string;
  name: string;
  reason: string;
  held_at: string;
  held_by_name: string | null;
};

/**
 * A box starts afresh only when its own saved choices changed: saving one box must not wipe what is
 * still being typed in another.
 */
const saved = (...choices: unknown[]) => JSON.stringify(choices);

/**
 * What each business chooses for HR. `hr_setup()` already holds the choices of every stage of the
 * plan; a stage shows its own box here when its part is built.
 */
export default async function HrSetupPage({ params }: PageProps<"/app/[orgSlug]/staff/hr-setup">) {
  const { orgSlug } = await params;
  const ws = await getHrWorkspace(orgSlug);
  const t = await getTranslations("hr.setup");
  const slug = ws.organisation.slug;
  const header = <PageHeader title={t("title")} description={t("description")} />;
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        {header}
        <MfaRequired next={`/app/${slug}/staff/hr-setup`} />
      </div>
    );
  const supabase = await createClient();
  const [setup, holdRows, team, listening] = await Promise.all([
    supabase.rpc("hr_setup", { p_org: ws.organisation.id }),
    supabase.rpc("hr_holds_list", { p_org: ws.organisation.id }),
    listTeam(ws),
    supabase.rpc("hr_listening", { p_org: ws.organisation.id }),
  ]);
  if (setup.error || holdRows.error || listening.error || !setup.data)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Alert tone="danger">{t("failed")}</Alert>
      </div>
    );
  const s = setup.data as unknown as Setup;
  const holds = (holdRows.data ?? []) as unknown as Hold[];
  const rules = s.retention.filter((r): r is KeepRule & { kind: KeepKind } =>
    (KEEP_BUILT as readonly string[]).includes(r.kind),
  );
  const c = s.settings;
  const people = team.filter((p) => p.inReach && p.membershipId).sort(byName);

  return (
    <div className="flex flex-col gap-6">
      {header}
      {isShowcase(ws) ? (
        <div data-demo-banner>
          <Alert tone="info" live={false}>
            {t("demoNote")}
          </Alert>
        </div>
      ) : null}
      {s.can_edit ? null : (
        <Alert tone="info" live={false}>
          {t("readOnly")}
        </Alert>
      )}
      {s.can_edit ? (
        <TintBox
          heading="h2"
          tone="cream"
          title={t("safe.title")}
          description={s.speak_up_on ? t("safe.on") : t("safe.off")}
        >
          <BoxBody>
            <SafeForm
              key={saved(
                c.report_readers,
                c.outside_name,
                c.outside_phone,
                c.reports_without_name,
                [
                  c.dpia.cases,
                  c.dpia.accidents,
                  c.dpia.changes,
                  c.parts.cases,
                  c.parts.accidents,
                  c.parts.changes,
                ],
                s.people,
              )}
              orgSlug={slug}
              version={s.version}
              settings={s.settings}
              people={s.people}
            />
          </BoxBody>
        </TintBox>
      ) : null}
      {s.can_edit ? (
        <TintBox
          heading="h2"
          tone="mauve"
          id="hiring"
          className="scroll-mt-24"
          title={t("hiring.title")}
          description={t("hiring.hint")}
        >
          <BoxBody>
            {c.vacancy_approval ? (
              <SecondOff
                key={saved(s.vacancy_off)}
                orgSlug={slug}
                what="vacancy_approval"
                title={t("hiring.approvalOn")}
                state={s.vacancy_off}
                canEdit={s.can_edit}
              />
            ) : null}
            <HiringForm
              key={saved(c.dpia.applicants, c.parts.applicants, c.vacancy_approval)}
              orgSlug={slug}
              version={s.version}
              settings={s.settings}
            />
          </BoxBody>
        </TintBox>
      ) : null}
      <TintBox heading="h2" tone="peach" title={t("keep")} description={t("keepHint")}>
        <BoxBody>
          <KeepForm
            key={saved(rules)}
            orgSlug={slug}
            version={s.version}
            rules={rules}
            canEdit={s.can_edit}
          />
        </BoxBody>
      </TintBox>
      <GrowingChoicesBox
        key={saved(
          c.one_to_one_every_weeks,
          c.share_one_to_ones,
          c.service_reminder,
          c.service_reminder_days,
          c.key_figures,
          s.positions,
        )}
        slug={slug}
        version={s.version}
        canEdit={s.can_edit}
        choices={s.settings}
        positions={s.positions}
      />
      <div id="pay" className="scroll-mt-24">
        <TintBox
          heading="h2"
          tone="cream"
          title={t("pay.title")}
          description={t("pay.description")}
        >
          <BoxBody>
            {c.pay_second_person ? (
              <SecondOff
                key={saved(s.second_off)}
                orgSlug={slug}
                what="pay_second_person"
                title={t("pay.secondOn")}
                state={s.second_off}
                canEdit={s.can_edit}
              />
            ) : null}
            <PayForm
              key={saved(c.pay_second_person, c.tips_by, c.tips_way)}
              orgSlug={slug}
              version={s.version}
              second={s.settings.pay_second_person}
              tipsBy={s.settings.tips_by}
              tipsWay={s.settings.tips_way}
              canEdit={s.can_edit}
            />
          </BoxBody>
        </TintBox>
      </div>
      <ListeningSetup
        slug={slug}
        version={s.version}
        canEdit={s.can_edit}
        parts={listening.data as unknown as Parts}
        settings={s.settings}
      />
      <HrConnectionsLink ws={ws} />
      <TintBox
        heading="h2"
        tone="mauve"
        title={t("holds")}
        count={holds.length}
        description={t("holdsHint")}
      >
        {holds.length ? (
          <div className="divide-border border-border divide-y border-t">
            {holds.map((h) => (
              <ActionRow
                key={h.id}
                title={h.name}
                meta={[
                  h.reason,
                  h.held_by_name
                    ? t("heldBy", { name: h.held_by_name, date: formatDate(h.held_at) })
                    : t("heldOn", { date: formatDate(h.held_at) }),
                ].join(" · ")}
              >
                <ActionForm action={releaseHold}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="holdId" value={h.id} />
                  <SubmitButton size="md" variant="secondary">
                    <span>
                      {t("release")}
                      <span className="sr-only">, {h.name}</span>
                    </span>
                  </SubmitButton>
                </ActionForm>
              </ActionRow>
            ))}
          </div>
        ) : null}
        <BoxBody>
          <ActionForm action={holdRecords} className="md:max-w-3xl">
            <input type="hidden" name="orgSlug" value={slug} />
            <div className="grid gap-4 md:grid-cols-2">
              <Field id="hold-person" label={t("person")}>
                <Select name="person" required defaultValue="">
                  <option value="">{t("choose")}</option>
                  {people.map((p) => (
                    <option key={p.membershipId} value={p.membershipId}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="hold-reason" label={t("reason")} hint={t("reasonHint")}>
                <Input name="reason" required minLength={3} maxLength={300} />
              </Field>
            </div>
            <SubmitButton size="md" variant="secondary" className="self-start">
              {t("hold")}
            </SubmitButton>
          </ActionForm>
        </BoxBody>
      </TintBox>
    </div>
  );
}
