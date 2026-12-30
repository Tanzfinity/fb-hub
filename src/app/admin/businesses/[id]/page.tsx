import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AdminPageHeader } from "@/app/admin/admin-page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { buttonVariants } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { uuidSchema } from "@/core/schemas";
import { contractEndDate, formatDate, formatDateTime, londonToday } from "@/core/time";
import {
  endGrant,
  grantModule,
  grantPlan,
  setBusinessDemo,
  setBusinessSuspension,
} from "../../actions";
import { givenDemos } from "../../demos/demos";
import { requireAdmin } from "../../guard";
import { scheduledGrants, type Grant } from "./scheduled-grants";
import { loaded } from "@/lib/supabase/loaded";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("platformAdmin");
  return { title: t("business.title"), robots: { index: false, follow: false } };
}

type Business = {
  id: string;
  name: string;
  slug: string;
  created_at: string;
  business_types: string[];
  is_demo: boolean;
  demo_expires_at: string | null;
  suspended_at: string | null;
  suspended_reason: string | null;
  archived_at: string | null;
  properties: { name: string; departments: number }[];
  roles: { role: string; people: number }[];
  owners: string[];
  modules: { key: string; name: string; on: boolean; granted: boolean; depends_on: string[] }[];
  grants: Grant[];
  plan: {
    grant_id: string;
    key: string;
    name: string;
    valid_from: string;
    valid_to: string | null;
  } | null;
  last_activity: string | null;
  history: {
    action: string;
    detail: { reason?: string; module?: string; plan?: string };
    at: string;
    by: string | null;
  }[];
};

/** One business: facts, plan controls and the history of admin actions. No operational data. */
export default async function AdminBusinessPage({ params }: PageProps<"/admin/businesses/[id]">) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const supabase = await requireAdmin(`/admin/businesses/${id}`);
  const t = await getTranslations("platformAdmin");
  const tb = await getTranslations("businessTypes");
  const [{ data }, { data: plans }] = await Promise.all([
    loaded(supabase.rpc("admin_business", { p_org: id })),
    loaded(
      supabase.from("plans").select("key, name, module_keys").is("archived_at", null).order("name"),
    ),
  ]);
  const b = data as Business | null;
  if (!b) notFound();
  // A demo that was given is looked after on the Demos page (without two-step sign-in that page says so).
  const demos = b.is_demo ? await givenDemos(`/admin/businesses/${id}`) : null;
  const given = b.is_demo && (!demos || demos.demos.some((d) => d.organisation_id === b.id));
  const planModules = new Set(plans?.find((p) => p.key === b.plan?.key)?.module_keys ?? []);
  const activeExtras = b.grants.filter((g) => g.active && g.kind === "module");
  const scheduled = scheduledGrants(b.grants, new Date().toISOString());
  const scheduledModules = new Set(scheduled.map((g) => g.module_key));
  const ungranted = b.modules.filter((m) => !m.granted && !scheduledModules.has(m.key));
  const today = londonToday();
  const dates = (from: string, to: string | null) =>
    to
      ? t("business.datesUntil", { from: formatDate(from), to: contractEndDate(to) })
      : t("business.dates", { from: formatDate(from) });
  const people = b.roles.reduce((s, r) => s + r.people, 0);
  const moduleName = new Map(b.modules.map((m) => [m.key, m.name]));

  return (
    <>
      <AdminPageHeader
        title={b.name}
        description={t("business.description")}
        back={{ href: "/admin/businesses", label: t("business.back") }}
        actions={
          <span className="flex flex-wrap gap-1">
            {b.suspended_at ? (
              <Badge tone="danger">{t("badges.suspended")}</Badge>
            ) : (
              <Badge tone="success">{t("badges.active")}</Badge>
            )}
            {b.is_demo ? <Badge tone="info">{t("badges.demo")}</Badge> : null}
          </span>
        }
      />

      {b.suspended_at ? (
        <Alert
          tone="danger"
          title={t("business.suspendedTitle", { when: formatDateTime(b.suspended_at) })}
        >
          {b.suspended_reason}
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("business.facts")}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            {(
              [
                ["address", `/app/${b.slug}`],
                ["owners", b.owners.join(", ") || "—"],
                ["joined", formatDateTime(b.created_at)],
                ["lastActive", b.last_activity ? formatDateTime(b.last_activity) : "—"],
                ["types", b.business_types.map((x) => tb(x as never)).join(", ") || "—"],
                ["people", String(people)],
                ["roles", b.roles.map((r) => `${r.role} ${r.people}`).join(" · ") || "—"],
                [
                  "properties",
                  b.properties
                    .map((p) =>
                      t("business.propertyLine", { name: p.name, departments: p.departments }),
                    )
                    .join(" · ") || "—",
                ],
              ] as const
            ).map(([k, v]) => (
              <div key={k}>
                <dt className="text-muted-foreground text-xs font-medium">
                  {t(`business.fields.${k}`)}
                </dt>
                <dd>{v}</dd>
              </div>
            ))}
            {b.is_demo && b.demo_expires_at ? (
              <div>
                <dt className="text-muted-foreground text-xs font-medium">
                  {t("business.fields.demoEnds")}
                </dt>
                <dd>{formatDateTime(b.demo_expires_at)}</dd>
              </div>
            ) : null}
          </dl>
          <p className="text-muted-foreground mt-4 text-xs">{t("business.privacy")}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("business.plan")}</CardTitle>
          <CardDescription>{t("business.planHint")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <section className="flex flex-col gap-3" aria-labelledby="plan-heading">
            <h3 id="plan-heading" className="eyebrow">
              {t("business.currentPlan")}
            </h3>
            {b.plan ? (
              <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                <span>
                  <span className="font-medium">{b.plan.name}</span>
                  <span className="text-muted-foreground">
                    {" "}
                    · {dates(b.plan.valid_from, b.plan.valid_to)}
                  </span>
                </span>
                <ActionForm action={endGrant}>
                  <input type="hidden" name="grantId" value={b.plan.grant_id} />
                  <SubmitButton size="sm" variant="secondary">
                    {t("business.endPlan")}
                  </SubmitButton>
                </ActionForm>
              </div>
            ) : (
              <p className="text-muted-foreground text-sm">{t("business.noPlan")}</p>
            )}
            {plans?.length ? (
              <details className="rounded-sm border p-3">
                <summary className="cursor-pointer text-sm font-semibold">
                  {b.plan ? t("business.changePlan") : t("business.grantPlan")}
                </summary>
                <ActionForm action={grantPlan} className="mt-3 gap-3">
                  <input type="hidden" name="organisationId" value={b.id} />
                  <GrantFields
                    idPrefix="plan"
                    today={today}
                    labels={{
                      from: t("business.from"),
                      to: t("business.to"),
                      toHint: t("business.toHint"),
                      note: t("business.note"),
                      noteHint: t("business.noteHint"),
                    }}
                  >
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="plan-key">{t("business.planLabel")}</Label>
                      <Select id="plan-key" name="plan" required defaultValue={b.plan?.key}>
                        {plans.map((p) => (
                          <option key={p.key} value={p.key}>
                            {p.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </GrantFields>
                  <SubmitButton size="sm" className="self-start">
                    {t("business.grantPlan")}
                  </SubmitButton>
                </ActionForm>
              </details>
            ) : (
              <p className="text-muted-foreground text-sm">{t("business.noPlans")}</p>
            )}
          </section>

          {scheduled.length ? (
            <section className="flex flex-col gap-2" aria-labelledby="scheduled-heading">
              <h3 id="scheduled-heading" className="eyebrow">
                {t("business.scheduled")}
              </h3>
              <ul className="divide-border flex flex-col divide-y">
                {scheduled.map((g) => {
                  const name =
                    g.kind === "package"
                      ? t("business.scheduledPlan", {
                          name:
                            plans?.find((p) => p.key === g.package_key)?.name ??
                            g.package_key ??
                            "",
                        })
                      : (moduleName.get(g.module_key ?? "") ?? g.module_key ?? "");
                  return (
                    <li
                      key={g.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                    >
                      <span>
                        <span className="font-medium">{name}</span>
                        <span className="text-muted-foreground">
                          {" "}
                          ·{" "}
                          {g.valid_to
                            ? t("business.startsUntil", {
                                from: formatDate(g.valid_from),
                                to: contractEndDate(g.valid_to),
                              })
                            : t("business.starts", { from: formatDate(g.valid_from) })}
                          {g.note ? ` · ${g.note}` : ""}
                        </span>
                      </span>
                      <ActionForm action={endGrant}>
                        <input type="hidden" name="grantId" value={g.id} />
                        <SubmitButton
                          size="sm"
                          variant="secondary"
                          aria-label={t("business.cancelGrantLabel", { name })}
                        >
                          {t("business.cancelGrant")}
                        </SubmitButton>
                      </ActionForm>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          <section className="flex flex-col gap-2" aria-labelledby="modules-heading">
            <h3 id="modules-heading" className="eyebrow">
              {t("business.moduleList")}
            </h3>
            <ul className="divide-border flex flex-col divide-y">
              {b.modules.map((m) => {
                const extras = activeExtras.filter((g) => g.module_key === m.key);
                return (
                  <li key={m.key} className="flex flex-col gap-1 py-2 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <span className="font-medium">{m.name}</span>
                        {m.depends_on.length ? (
                          <span className="text-muted-foreground text-xs">
                            {" "}
                            ·{" "}
                            {t("business.needs", {
                              modules: m.depends_on.map((d) => moduleName.get(d) ?? d).join(", "),
                            })}
                          </span>
                        ) : null}
                      </span>
                      <span className="flex flex-wrap items-center gap-1">
                        {planModules.has(m.key) ? (
                          <Badge tone="info">{t("business.inPlan")}</Badge>
                        ) : null}
                        {m.granted ? (
                          <Badge tone={m.on ? "success" : "neutral"}>
                            {m.on ? t("business.on") : t("business.off")}
                          </Badge>
                        ) : (
                          <Badge>{t("business.notGranted")}</Badge>
                        )}
                      </span>
                    </div>
                    {extras.map((g) => (
                      <div
                        key={g.id}
                        className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <span>
                          {g.source === "trial" ? t("business.trial") : t("business.extra")} ·{" "}
                          {dates(g.valid_from, g.valid_to)}
                          {g.note ? ` · ${g.note}` : ""}
                        </span>
                        <ActionForm action={endGrant}>
                          <input type="hidden" name="grantId" value={g.id} />
                          <SubmitButton
                            size="sm"
                            variant="secondary"
                            aria-label={t("business.endGrantLabel", { name: m.name })}
                          >
                            {t("business.endGrant")}
                          </SubmitButton>
                        </ActionForm>
                      </div>
                    ))}
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="flex flex-col gap-3" aria-labelledby="add-module-heading">
            <h3 id="add-module-heading" className="eyebrow">
              {t("business.addModule")}
            </h3>
            <ActionForm action={grantModule} className="gap-3">
              <input type="hidden" name="organisationId" value={b.id} />
              <GrantFields
                idPrefix="module"
                today={today}
                labels={{
                  from: t("business.from"),
                  to: t("business.to"),
                  toHint: t("business.toHint"),
                  note: t("business.note"),
                  noteHint: t("business.noteHint"),
                }}
              >
                <div className="flex flex-col gap-1">
                  <Label htmlFor="module-key">{t("business.moduleLabel")}</Label>
                  <Select id="module-key" name="module" required>
                    {(ungranted.length ? ungranted : b.modules).map((m) => (
                      <option key={m.key} value={m.key}>
                        {m.name}
                      </option>
                    ))}
                  </Select>
                  {ungranted.length === 0 ? (
                    <p className="text-muted-foreground text-xs">{t("business.allGranted")}</p>
                  ) : null}
                </div>
              </GrantFields>
              <SubmitButton size="sm" className="self-start">
                {t("business.grantModule")}
              </SubmitButton>
            </ActionForm>
          </section>
        </CardContent>
      </Card>

      {b.is_demo ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("business.demo")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-3">
            {given ? (
              <>
                <p className="text-sm">{t("business.demoGiven")}</p>
                <Link
                  href="/admin/demos"
                  className={buttonVariants({ variant: "secondary", size: "sm" })}
                >
                  {t("business.toDemos")}
                </Link>
              </>
            ) : null}
            {(given ? [] : (["extend", "end"] as const)).map((a) => (
              <ActionForm key={a} action={setBusinessDemo}>
                <input type="hidden" name="organisationId" value={b.id} />
                <input type="hidden" name="demoAction" value={a} />
                <SubmitButton size="sm" variant={a === "end" ? "destructive" : "secondary"}>
                  {t(`business.demoActions.${a}`)}
                </SubmitButton>
              </ActionForm>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>
            {b.suspended_at ? t("business.reactivateTitle") : t("business.suspendTitle")}
          </CardTitle>
          <CardDescription>
            {b.suspended_at ? t("business.reactivateHint") : t("business.suspendHint")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={setBusinessSuspension} className="gap-3">
            <input type="hidden" name="organisationId" value={b.id} />
            <input type="hidden" name="suspend" value={b.suspended_at ? "0" : "1"} />
            {b.suspended_at ? null : (
              <div className="flex flex-col gap-1">
                <Label htmlFor="suspend-reason">{t("business.reason")}</Label>
                <Input
                  id="suspend-reason"
                  name="reason"
                  required
                  maxLength={300}
                  placeholder={t("business.reasonHint")}
                />
              </div>
            )}
            <SubmitButton
              size="sm"
              variant={b.suspended_at ? "primary" : "destructive"}
              className="self-start"
            >
              {b.suspended_at ? t("business.reactivate") : t("business.suspend")}
            </SubmitButton>
          </ActionForm>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("business.history")}</CardTitle>
        </CardHeader>
        <CardContent>
          {!b.history.length ? (
            <p className="text-muted-foreground text-sm">{t("business.noHistory")}</p>
          ) : (
            <ul className="divide-border flex flex-col divide-y text-sm">
              {b.history.map((h, i) => (
                <li key={i} className="flex flex-wrap gap-x-3 gap-y-1 py-2">
                  <span className="font-medium">
                    {t(`actions.${h.action.replace(".", "_")}` as never)}
                  </span>
                  <span>
                    {[
                      h.detail.module ? (moduleName.get(h.detail.module) ?? h.detail.module) : null,
                      h.detail.plan
                        ? (plans?.find((p) => p.key === h.detail.plan)?.name ?? h.detail.plan)
                        : null,
                      h.detail.reason,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  <span className="text-muted-foreground ml-auto text-xs">
                    {formatDateTime(h.at)}
                    {h.by ? ` · ${h.by}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}

/** Start date, optional end date (inclusive, UK time) and note for a grant form. */
function GrantFields({
  idPrefix,
  today,
  labels,
  children,
}: {
  idPrefix: string;
  today: string;
  labels: { from: string; to: string; toHint: string; note: string; noteHint: string };
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {children}
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${idPrefix}-from`}>{labels.from}</Label>
        <Input id={`${idPrefix}-from`} name="from" type="date" required defaultValue={today} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${idPrefix}-to`}>{labels.to}</Label>
        <Input
          id={`${idPrefix}-to`}
          name="to"
          type="date"
          aria-describedby={`${idPrefix}-to-hint`}
        />
        <p id={`${idPrefix}-to-hint`} className="text-muted-foreground text-xs">
          {labels.toHint}
        </p>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${idPrefix}-note`}>{labels.note}</Label>
        <Input
          id={`${idPrefix}-note`}
          name="note"
          maxLength={200}
          aria-describedby={`${idPrefix}-note-hint`}
        />
        <p id={`${idPrefix}-note-hint`} className="text-muted-foreground text-xs">
          {labels.noteHint}
        </p>
      </div>
    </div>
  );
}
