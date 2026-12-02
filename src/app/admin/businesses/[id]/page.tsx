import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Input, Label } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { uuidSchema } from "@/core/schemas";
import { formatDateTime } from "@/core/time";
import { setBusinessDemo, setBusinessModule, setBusinessSuspension } from "../../actions";
import { requireAdmin } from "../../guard";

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
  modules: { key: string; name: string; on: boolean; depends_on: string[] }[];
  last_activity: string | null;
  history: {
    action: string;
    detail: { reason?: string; module?: string };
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
  const { data } = await supabase.rpc("admin_business", { p_org: id });
  const b = data as Business | null;
  if (!b) notFound();
  const people = b.roles.reduce((s, r) => s + r.people, 0);
  const moduleName = new Map(b.modules.map((m) => [m.key, m.name]));

  return (
    <>
      <PageHeader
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
          <CardTitle>{t("business.modules")}</CardTitle>
          <CardDescription>{t("business.modulesHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-border flex flex-col divide-y">
            {b.modules.map((m) => (
              <li
                key={m.key}
                className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm"
              >
                <span>
                  <span className="font-medium">{m.name}</span>
                  {m.depends_on.length ? (
                    <span className="text-muted-foreground text-xs">
                      {" "}
                      · {t("business.needs", { modules: m.depends_on.join(", ") })}
                    </span>
                  ) : null}
                </span>
                <span className="flex items-center gap-2">
                  <Badge tone={m.on ? "success" : "neutral"}>
                    {m.on ? t("business.on") : t("business.off")}
                  </Badge>
                  <ActionForm action={setBusinessModule}>
                    <input type="hidden" name="organisationId" value={b.id} />
                    <input type="hidden" name="module" value={m.key} />
                    <input type="hidden" name="on" value={m.on ? "0" : "1"} />
                    <SubmitButton size="sm" variant="secondary">
                      {m.on
                        ? t("business.switchOff", { name: m.name })
                        : t("business.switchOn", { name: m.name })}
                    </SubmitButton>
                  </ActionForm>
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      {b.is_demo ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("business.demo")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            {(["extend", "end"] as const).map((a) => (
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
