import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Alert } from "@/components/ui/feedback";
import { Field, Select, Textarea } from "@/components/ui/form-controls";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatDate } from "@/core/time";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { getHrWorkspace } from "@/modules/hr/access";
import { removeSuccessor, saveSuccessor } from "@/modules/staff/growing/actions";
import { GrowingHeader } from "@/modules/staff/growing/components/growing-header";
import type { Successors } from "@/modules/staff/growing/types";
import { twoStepOk } from "@/core/two-step";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.growing.titles");
  return { title: t("successors") };
}

/** Who could take over a position. HR only; the page says so, and that the person can ask for a copy. */
export default async function SuccessorsPage({
  params,
}: PageProps<"/app/[orgSlug]/staff/goals/successors">) {
  const { orgSlug } = await params;
  const ws = await getHrWorkspace(orgSlug);
  const t = await getTranslations("hr.growing");
  const slug = ws.organisation.slug;
  const header = <GrowingHeader ws={ws} page="successors" />;
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        {header}
        <MfaRequired next={`/app/${slug}/staff/goals/successors`} />
      </div>
    );
  const supabase = await createClient();
  const { data } = await loaded(supabase.rpc("hr_successors", { p_org: ws.organisation.id }));
  const s = data as unknown as Successors;
  const choice = (name: string, label: string, items: { id: string; name: string }[]) => (
    <Field id={`successor-${name}`} label={label}>
      <Select name={name} required defaultValue={items.length === 1 ? items[0]!.id : ""}>
        {items.length === 1 ? null : <option value="">{t("successors.choose")}</option>}
        {items.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </Select>
    </Field>
  );
  return (
    <div className="flex flex-col gap-6">
      {header}
      <Alert tone="info" live={false}>
        {t("successors.who")}
      </Alert>
      <TintBox
        heading="h2"
        tone="peach"
        title={t("titles.successors")}
        count={s.rows.length}
        className="max-w-4xl"
      >
        {s.rows.length ? null : (
          <BoxBody className="text-muted-foreground">{t("successors.none")}</BoxBody>
        )}
        <OpenRows>
          {s.rows.map((r) => (
            <OpenRow
              key={r.id}
              title={r.name}
              meta={t("successors.for", { position: r.position, place: r.location })}
            >
              <div className="flex flex-col gap-3">
                <ActionForm action={saveSuccessor}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="id" value={r.id} />
                  <Field
                    id={`note-${r.id}`}
                    label={t("successors.note")}
                    hint={t("successors.copy")}
                  >
                    <Textarea name="note" maxLength={1000} rows={3} defaultValue={r.note ?? ""} />
                  </Field>
                  <p className="text-muted-foreground text-sm">
                    {t("setBy", { name: r.by_name, date: formatDate(r.at) })}
                  </p>
                  <SubmitButton className="self-start">{t("save")}</SubmitButton>
                </ActionForm>
                <ActionForm action={removeSuccessor}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="id" value={r.id} />
                  <SubmitButton variant="ghost" className="self-start">
                    <span>
                      {t("successors.remove")}
                      <span className="sr-only">, {r.name}</span>
                    </span>
                  </SubmitButton>
                </ActionForm>
              </div>
            </OpenRow>
          ))}
          <OpenRow title={t("successors.add")} openLabel={t("add")}>
            <ActionForm action={saveSuccessor}>
              <input type="hidden" name="orgSlug" value={slug} />
              <div className="grid gap-4 sm:grid-cols-2">
                {choice("position", t("successors.position"), s.positions)}
                {choice("location", t("successors.place"), s.locations)}
                {choice("person", t("successors.person"), s.people)}
              </div>
              <Field id="successor-note" label={t("successors.note")} hint={t("successors.copy")}>
                <Textarea name="note" maxLength={1000} rows={3} />
              </Field>
              <SubmitButton className="self-start">{t("successors.add")}</SubmitButton>
            </ActionForm>
          </OpenRow>
        </OpenRows>
      </TintBox>
    </div>
  );
}
