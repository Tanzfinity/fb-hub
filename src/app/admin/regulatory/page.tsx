import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AdminPageHeader } from "@/app/admin/admin-page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { NATIONS } from "@/core/nations";
import { formatDate, formatDateTime } from "@/core/time";
import { DOC_TYPES, REG_CATEGORIES } from "@/modules/regulatory/categories";
import { getSessionClaims } from "@/core/auth";
import { TwoStepNeeded } from "../demos/two-step-needed";
import { requireAdmin } from "../guard";
import { formatPence } from "@/core/money";
import {
  addCandidate,
  analyseWaitingVersions,
  decideCandidate,
  setSourceEnabled,
  testSource,
} from "./actions";
import { liveAvailable } from "@/core/ai/flags";
import { loaded } from "@/lib/supabase/loaded";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("platformAdmin.regulatory");
  return { title: t("title"), robots: { index: false, follow: false } };
}

/**
 * Taventra Console for the shared regulations Library: what waits for verification, Library candidates
 * and source health. Platform items live here, not in any business's Action Centre.
 */
export default async function AdminRegulatoryPage() {
  const supabase = await requireAdmin("/admin/regulatory");
  const t = await getTranslations("platformAdmin.regulatory");
  const r = await getTranslations("regulatory");
  const [queue, sources, candidates, aiStatus] = await Promise.all([
    supabase.rpc("reg_admin_queue"),
    supabase.rpc("reg_admin_sources"),
    supabase
      .from("reg_library_candidates")
      .select(
        "id, title, official_url, authority, doc_type, category, nations, relevance, evidence, created_at",
      )
      .is("decision", null)
      .order("created_at")
      .order("id")
      .limit(200),
    // Only with two-step sign-in, as every decision here: without it the rest of the page still opens.
    (await getSessionClaims())?.aal === "aal2"
      ? loaded(supabase.rpc("reg_admin_ai_status"))
      : Promise.resolve({ data: null }),
  ]);
  const failed = queue.error || sources.error || candidates.error;
  const queueRows = queue.data ?? [];
  const sourceRows = sources.data ?? [];
  const ai = (aiStatus.data ?? null) as {
    budget_pence: number;
    used_millipence_this_month: number;
    waiting_practice: number;
    waiting_live: number;
  } | null;
  const live = liveAvailable() && (ai?.budget_pence ?? 0) > 0;
  const failing = sourceRows.filter((s) => s.status === "failing" || s.status === "blocked").length;

  return (
    <>
      <AdminPageHeader title={t("title")} description={t("description")} />
      {failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}
      <Alert tone={queueRows.length || failing ? "warning" : "info"}>
        {t("banner", { queue: queueRows.length, failing })}
      </Alert>
      <p className="text-muted-foreground text-sm">{t("twoStepNote")}</p>

      <Card>
        <CardHeader>
          <CardTitle>{t("analysis.title")}</CardTitle>
          <CardDescription>{t("analysis.description")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {ai ? (
            <ul className="flex flex-col gap-1 text-sm">
              <li>
                {t("analysis.mode", {
                  mode: live ? t("analysis.modeLive") : t("analysis.modePractice"),
                })}
              </li>
              <li>
                {t("analysis.budget", {
                  used: formatPence(Math.ceil(ai.used_millipence_this_month / 1000)),
                  budget: formatPence(ai.budget_pence),
                })}
              </li>
              <li>
                {t("analysis.waiting", {
                  count: live ? ai.waiting_live : ai.waiting_practice,
                })}
              </li>
            </ul>
          ) : (
            <TwoStepNeeded path="/admin/regulatory" body={t("analysis.twoStep")} />
          )}
          <p className="text-muted-foreground text-sm">{t("analysis.liveNote")}</p>
          {ai ? (
            <ActionForm action={analyseWaitingVersions} className="gap-2">
              <div>
                <SubmitButton>{t("analysis.run")}</SubmitButton>
              </div>
            </ActionForm>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("queue.title")}</CardTitle>
          <CardDescription>{t("queue.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          {queueRows.length === 0 ? (
            <EmptyState title={t("queue.empty")} />
          ) : (
            <ul className="divide-border flex flex-col divide-y">
              {queueRows.map((q) => (
                <li
                  key={q.version_id}
                  className="flex flex-wrap items-center justify-between gap-2 py-3"
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <Link
                      href={`/admin/regulatory/version/${q.version_id}`}
                      className="font-semibold underline"
                    >
                      {q.title}
                    </Link>
                    <span className="text-muted-foreground text-sm">
                      {t("queue.meta", {
                        authority: q.authority,
                        version: q.version_no,
                        when: formatDateTime(q.retrieved_at),
                      })}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Badge>{r(`item.changeKinds.${q.change_kind}`)}</Badge>
                    {q.needs_more ? <Badge tone="warning">{t("queue.needsMore")}</Badge> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("candidates.title")}</CardTitle>
          <CardDescription>{t("candidates.description")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {(candidates.data ?? []).length === 0 ? (
            <EmptyState title={t("candidates.empty")} />
          ) : (
            <ul className="divide-border flex flex-col divide-y">
              {(candidates.data ?? []).map((c) => (
                <li key={c.id} className="flex flex-col gap-2 py-3">
                  <span className="font-semibold">{c.title}</span>
                  <span className="text-muted-foreground text-sm break-all">{c.official_url}</span>
                  <span className="text-sm">
                    {t("candidates.meta", {
                      authority: c.authority,
                      type: r(`docTypes.${c.doc_type}`),
                      category: r(`categories.${c.category}`),
                      nations: c.nations.length
                        ? c.nations.map((n) => r(`nations.${n}`)).join(", ")
                        : t("allNations"),
                    })}
                  </span>
                  <p className="text-sm">
                    <span className="font-medium">{t("candidates.relevance")}: </span>
                    {c.relevance}
                  </p>
                  <p className="text-sm">
                    <span className="font-medium">{t("candidates.evidence")}: </span>
                    {c.evidence}
                  </p>
                  <ActionForm action={decideCandidate} className="gap-2">
                    <input type="hidden" name="candidateId" value={c.id} />
                    <div className="flex max-w-md flex-col gap-1">
                      <Label htmlFor={`cand-${c.id}-note`}>{t("candidates.note")}</Label>
                      <Input id={`cand-${c.id}-note`} name="note" maxLength={2000} />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <SubmitButton size="sm" name="decision" value="approved">
                        {t("candidates.approve")}
                      </SubmitButton>
                      <SubmitButton size="sm" variant="secondary" name="decision" value="rejected">
                        {t("candidates.reject")}
                      </SubmitButton>
                    </div>
                  </ActionForm>
                </li>
              ))}
            </ul>
          )}

          <ActionForm action={addCandidate} className="gap-3">
            <h3 className="text-base font-semibold">{t("candidates.addTitle")}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="cand-title">{t("candidates.fields.title")}</Label>
                <Input id="cand-title" name="title" required maxLength={500} />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="cand-url">{t("candidates.fields.officialUrl")}</Label>
                <Input
                  id="cand-url"
                  name="officialUrl"
                  type="url"
                  required
                  pattern="https://.+"
                  maxLength={2000}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="cand-authority">{t("candidates.fields.authority")}</Label>
                <Input id="cand-authority" name="authority" required maxLength={200} />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="cand-type">{t("candidates.fields.docType")}</Label>
                <Select id="cand-type" name="docType" required defaultValue="guidance">
                  {DOC_TYPES.map((d) => (
                    <option key={d} value={d}>
                      {r(`docTypes.${d}`)}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="cand-category">{t("candidates.fields.category")}</Label>
                <Select id="cand-category" name="category" required defaultValue="food_safety">
                  {REG_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {r(`categories.${c}`)}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">{t("candidates.fields.nations")}</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {NATIONS.map((n) => (
                  <CheckboxTile key={n} name="nations" value={n} label={r(`nations.${n}`)} />
                ))}
              </div>
            </fieldset>
            <div className="flex flex-col gap-1">
              <Label htmlFor="cand-relevance">{t("candidates.fields.relevance")}</Label>
              <Textarea id="cand-relevance" name="relevance" required maxLength={2000} rows={3} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="cand-evidence">{t("candidates.fields.evidence")}</Label>
              <Textarea id="cand-evidence" name="evidence" required maxLength={4000} rows={3} />
            </div>
            <SubmitButton size="sm" className="self-start">
              {t("candidates.add")}
            </SubmitButton>
          </ActionForm>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("sources.title")}</CardTitle>
          <CardDescription>{t("sources.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          {sourceRows.length === 0 ? (
            <EmptyState title={t("sources.empty")} />
          ) : (
            <ul className="divide-border flex flex-col divide-y">
              {sourceRows.map((s) => (
                <li key={s.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="font-semibold">
                      {s.authority} · {s.name}
                    </span>
                    <span className="text-muted-foreground text-sm">
                      {t("sources.meta", {
                        method: s.method,
                        last: s.last_success_at
                          ? formatDate(s.last_success_at)
                          : t("sources.never"),
                        next: s.next_check_at
                          ? formatDateTime(s.next_check_at)
                          : t("sources.notScheduled"),
                        failures: s.consecutive_failures,
                      })}
                    </span>
                    {s.last_error ? (
                      <span className="text-danger text-sm">{s.last_error}</span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      tone={
                        s.status === "working"
                          ? "success"
                          : s.status === "failing" || s.status === "blocked"
                            ? "danger"
                            : "neutral"
                      }
                    >
                      {t(`sources.statuses.${s.status}`)}
                    </Badge>
                    {s.simulated ? <Badge>{t("sources.simulated")}</Badge> : null}
                    <ActionForm action={testSource}>
                      <input type="hidden" name="sourceId" value={s.id} />
                      <SubmitButton size="sm" variant="secondary">
                        {t("sources.test")}
                      </SubmitButton>
                    </ActionForm>
                    <ActionForm action={setSourceEnabled}>
                      <input type="hidden" name="sourceId" value={s.id} />
                      <input type="hidden" name="on" value={s.enabled ? "0" : "1"} />
                      <SubmitButton size="sm" variant="secondary">
                        {s.enabled ? t("sources.disable") : t("sources.enable")}
                      </SubmitButton>
                    </ActionForm>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="text-muted-foreground mt-3 text-sm">{t("sources.testNote")}</p>
        </CardContent>
      </Card>
    </>
  );
}
