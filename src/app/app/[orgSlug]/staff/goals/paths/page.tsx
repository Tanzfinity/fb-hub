import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Select } from "@/components/ui/form-controls";
import { ActionRow, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { savePosition } from "@/modules/staff/growing/actions";
import { GrowingHeader } from "@/modules/staff/growing/components/growing-header";
import type { Paths } from "@/modules/staff/growing/types";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.growing.titles");
  return { title: t("paths") };
}

/** For each position: the skills it asks for and the positions that can follow it. */
export default async function PathsPage({ params }: PageProps<"/app/[orgSlug]/staff/goals/paths">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  requireModule(ws, "hr_pay");
  if (!can(ws, "staff.reviews")) notFound();
  const t = await getTranslations("hr.growing");
  const tl = await getTranslations("staff.skills.levels");
  const slug = ws.organisation.slug;
  const header = <GrowingHeader ws={ws} page="paths" />;
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        {header}
        <MfaRequired next={`/app/${slug}/staff/goals/paths`} />
      </div>
    );
  const supabase = await createClient();
  const { data } = await loaded(supabase.rpc("hr_paths", { p_org: ws.organisation.id }));
  const paths = data as unknown as Paths;
  return (
    <div className="flex flex-col gap-6">
      {header}
      {paths.can_edit ? null : (
        <Alert tone="info" live={false}>
          {t("paths.readOnly")}
        </Alert>
      )}
      <TintBox
        heading="h2"
        tone="peach"
        title={t("paths.positions")}
        count={paths.positions.length}
      >
        {paths.positions.length ? (
          <OpenRows>
            {paths.positions.map((p) => {
              const meta = [
                p.skills.length
                  ? t("paths.skillCount", { n: p.skills.length })
                  : t("paths.noSkills"),
                p.next.length
                  ? t("paths.leadsTo", { names: p.next.map((n) => n.name).join(", ") })
                  : null,
              ]
                .filter(Boolean)
                .join(" · ");
              const level = new Map(p.skills.map((s) => [s.id, s.level]));
              const next = new Set(p.next.map((n) => n.id));
              if (!paths.can_edit)
                return p.skills.length ? (
                  <OpenRow key={p.id} title={p.name} meta={meta}>
                    <ul className="flex flex-col gap-1">
                      {p.skills.map((s) => (
                        <li key={s.id}>
                          {s.name}: <strong>{tl(s.level)}</strong>
                        </li>
                      ))}
                    </ul>
                  </OpenRow>
                ) : (
                  <ActionRow key={p.id} title={p.name} meta={meta} />
                );
              return (
                <OpenRow key={p.id} title={p.name} meta={meta}>
                  <ActionForm action={savePosition}>
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="position" value={p.id} />
                    <fieldset>
                      <legend className="mb-2 font-bold">{t("paths.skills")}</legend>
                      {paths.skills.length ? (
                        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                          {paths.skills.map((s) => (
                            <Field key={s.id} id={`${p.id}-${s.id}`} label={s.name}>
                              <Select name={`skill_${s.id}`} defaultValue={level.get(s.id) ?? ""}>
                                <option value="">{t("paths.notAsked")}</option>
                                {(["learning", "competent", "trainer"] as const).map((l) => (
                                  <option key={l} value={l}>
                                    {tl(l)}
                                  </option>
                                ))}
                              </Select>
                            </Field>
                          ))}
                        </div>
                      ) : (
                        <p className="text-muted-foreground">{t("paths.addSkills")}</p>
                      )}
                    </fieldset>
                    {paths.positions.length > 1 ? (
                      <fieldset>
                        <legend className="mb-2 font-bold">{t("paths.next")}</legend>
                        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          {paths.positions
                            .filter((n) => n.id !== p.id)
                            .map((n) => (
                              <CheckboxTile
                                key={n.id}
                                name="next"
                                value={n.id}
                                label={n.name}
                                defaultChecked={next.has(n.id)}
                              />
                            ))}
                        </div>
                      </fieldset>
                    ) : null}
                    <SubmitButton className="self-start">{t("save")}</SubmitButton>
                  </ActionForm>
                </OpenRow>
              );
            })}
          </OpenRows>
        ) : (
          <EmptyState title={t("paths.none")} />
        )}
      </TintBox>
    </div>
  );
}
