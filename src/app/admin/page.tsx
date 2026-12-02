import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Logo } from "@/components/brand/logo";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { requireUser } from "@/core/auth";
import { formatDateTime } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { declineRequest, grantAccess, revokeAccess } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("access.admin");
  return { title: t("title"), robots: { index: false, follow: false } };
}

const TONE = { new: "info", granted: "success", declined: "neutral" } as const;

/** Platform owner: approve businesses that may create a workspace. */
export default async function AdminAccessPage() {
  await requireUser("/admin");
  const supabase = await createClient();
  const { data: isAdmin } = await supabase.rpc("am_platform_admin");
  if (!isAdmin) notFound();
  const t = await getTranslations("access.admin");
  const [{ data: requests }, { data: grants }] = await Promise.all([
    supabase
      .from("access_requests")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.from("access_grants").select("*").order("granted_at", { ascending: false }),
  ]);
  const granted = new Set((grants ?? []).map((g) => g.email.toLowerCase()));

  return (
    <div className="flex min-h-full flex-1 flex-col items-center px-4 py-10">
      <Link href="/app" className="mb-8" aria-label="F&B Hub">
        <Logo />
      </Link>
      <main id="main" className="flex w-full max-w-4xl flex-col gap-6">
        <PageHeader title={t("title")} description={t("description")} />

        <Card>
          <CardHeader>
            <CardTitle>{t("requestsTitle")}</CardTitle>
            <CardDescription>{t("requestsDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            {!requests?.length ? (
              <p className="text-muted-foreground text-sm">{t("noRequests")}</p>
            ) : (
              <ul className="divide-border flex flex-col divide-y">
                {requests.map((r) => (
                  <li key={r.id} className="flex flex-col gap-2 py-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{r.business_name}</span>
                      <Badge tone={TONE[r.status]}>{t(`status.${r.status}`)}</Badge>
                      <span className="text-muted-foreground ml-auto text-xs">
                        {formatDateTime(r.created_at)}
                      </span>
                    </div>
                    <p className="text-sm">
                      {r.contact_name} · {r.email}
                      {r.phone ? ` · ${r.phone}` : ""}
                    </p>
                    {r.message ? (
                      <p className="text-muted-foreground text-sm">{r.message}</p>
                    ) : null}
                    {r.status === "new" ? (
                      <div className="flex flex-wrap gap-2">
                        <ActionForm action={grantAccess}>
                          <input type="hidden" name="email" value={r.email} />
                          <input type="hidden" name="requestId" value={r.id} />
                          <input type="hidden" name="note" value={r.business_name} />
                          <SubmitButton size="sm" disabled={granted.has(r.email.toLowerCase())}>
                            {t("grant")}
                          </SubmitButton>
                        </ActionForm>
                        <ActionForm action={declineRequest}>
                          <input type="hidden" name="requestId" value={r.id} />
                          <SubmitButton size="sm" variant="secondary">
                            {t("decline")}
                          </SubmitButton>
                        </ActionForm>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("grantsTitle")}</CardTitle>
            <CardDescription>{t("grantsDescription")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <ActionForm action={grantAccess} className="sm:flex-row sm:items-end">
              <div className="flex-1">
                <Field id="grant-email" label={t("email")}>
                  <Input name="email" type="email" required maxLength={254} />
                </Field>
              </div>
              <div className="flex-1">
                <Field id="grant-note" label={t("note")} optionalLabel={t("optional")}>
                  <Input name="note" maxLength={500} />
                </Field>
              </div>
              <SubmitButton>{t("grant")}</SubmitButton>
            </ActionForm>
            {!grants?.length ? (
              <p className="text-muted-foreground text-sm">{t("noGrants")}</p>
            ) : (
              <ul className="divide-border flex flex-col divide-y">
                {grants.map((g) => (
                  <li key={g.email} className="flex flex-wrap items-center gap-3 py-3">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-medium">{g.email}</span>
                      <span className="text-muted-foreground text-xs">
                        {[g.note, formatDateTime(g.granted_at)].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <ActionForm action={revokeAccess}>
                      <input type="hidden" name="email" value={g.email} />
                      <SubmitButton size="sm" variant="ghost">
                        {t("revoke")}
                      </SubmitButton>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
