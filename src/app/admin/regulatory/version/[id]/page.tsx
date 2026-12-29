import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AdminPageHeader } from "@/app/admin/admin-page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Label, Textarea } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { uuidSchema } from "@/core/schemas";
import { formatDateTime } from "@/core/time";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { officialLink } from "@/modules/regulatory/links";
import { requireAdmin } from "../../../guard";
import { saveItemFacts, verifyVersion } from "../../actions";
import { FactsFields, type FactValues } from "../../facts-fields";
import { loaded } from "@/lib/supabase/loaded";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("platformAdmin.regulatory.verify");
  return { title: t("title"), robots: { index: false, follow: false } };
}

/**
 * One version beside its facts: the official text as retrieved (never edited here) on the left, the facts to
 * confirm on the right. Verifying needs a two-step sign-in; the database refuses otherwise.
 */
export default async function AdminRegulatoryVersionPage({
  params,
}: PageProps<"/admin/regulatory/version/[id]">) {
  const { id: raw } = await params;
  const id = uuidSchema.safeParse(raw);
  if (!id.success) notFound();
  const supabase = await requireAdmin(`/admin/regulatory/version/${id.data}`);
  const t = await getTranslations("platformAdmin.regulatory.verify");
  const r = await getTranslations("regulatory");

  const { data: version } = await loaded(
    supabase
      .from("reg_item_versions")
      .select("id, item_id, version_no, change_kind, retrieved_at, source_updated_at")
      .eq("id", id.data)
      .maybeSingle(),
  );
  if (!version) notFound();

  const [item, sections, analyses, decisions] = await Promise.all([
    loaded(
      supabase
        .from("reg_items")
        .select(
          "id, title, authority, canonical_url, doc_type, effective_from, jurisdictions, categories, area_keys, status",
        )
        .eq("id", version.item_id)
        .maybeSingle(),
    ),
    fetchAll((from, to) =>
      supabase
        .from("reg_version_sections")
        .select("id, ord, anchor, heading, body")
        .eq("version_id", version.id)
        .order("ord")
        .order("id")
        .range(from, to),
    ).then(
      (res) => (res.error ? null : (res.data ?? [])),
      () => null,
    ),
    loaded(
      supabase
        .from("reg_analyses")
        .select("id, method, fields, created_at")
        .eq("version_id", version.id)
        .order("created_at", { ascending: false })
        .limit(1),
    ),
    loaded(
      supabase
        .from("reg_verifications")
        .select("id, decision, notes, created_at")
        .eq("version_id", version.id)
        .order("created_at", { ascending: false }),
    ),
  ]);
  if (!item.data) notFound();
  const it = item.data;
  const link = officialLink(it.canonical_url, it.canonical_url);
  const values: FactValues = {
    docType: it.doc_type,
    effectiveFrom: it.effective_from,
    jurisdictions: it.jurisdictions,
    categories: it.categories,
    areas: it.area_keys,
  };
  const suggested = analyses.data?.[0];

  return (
    <>
      <AdminPageHeader
        title={it.title}
        description={t("meta", {
          authority: it.authority ?? "",
          version: version.version_no,
          when: formatDateTime(version.retrieved_at),
        })}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{r(`item.changeKinds.${version.change_kind}`)}</Badge>
        <Badge tone="info">{r(`item.statuses.${it.status}`)}</Badge>
        {link ? (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-semibold underline"
          >
            {t("official")}
            <span className="sr-only"> {t("newTab")}</span>
          </a>
        ) : null}
        <Link href="/admin/regulatory" className="text-sm underline">
          {t("back")}
        </Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("textTitle")}</CardTitle>
            <CardDescription>{t("textDescription")}</CardDescription>
          </CardHeader>
          <CardContent className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto">
            {sections === null ? <Alert tone="danger">{t("loadError")}</Alert> : null}
            {sections && sections.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t("noText")}</p>
            ) : null}
            {(sections ?? []).map((s) => (
              <section key={s.id} className="flex flex-col gap-1">
                {s.heading ? <h3 className="text-sm font-semibold">{s.heading}</h3> : null}
                <p className="text-sm whitespace-pre-wrap">{s.body}</p>
              </section>
            ))}
          </CardContent>
        </Card>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>{t("decideTitle")}</CardTitle>
              <CardDescription>{t("decideDescription")}</CardDescription>
            </CardHeader>
            <CardContent>
              {suggested ? (
                <Alert tone="info" className="mb-4">
                  {t("suggested", { method: suggested.method })}
                </Alert>
              ) : null}
              <ActionForm action={verifyVersion} className="gap-4">
                <input type="hidden" name="versionId" value={version.id} />
                <FactsFields idPrefix="verify" values={values} />
                <div className="flex flex-col gap-1">
                  <Label htmlFor="verify-notes">{t("notes")}</Label>
                  <Textarea id="verify-notes" name="notes" maxLength={4000} rows={3} />
                </div>
                <div className="flex flex-wrap gap-2">
                  <SubmitButton size="sm" name="decision" value="verified">
                    {t("decisions.verified")}
                  </SubmitButton>
                  <SubmitButton size="sm" variant="secondary" name="decision" value="needs_more">
                    {t("decisions.needs_more")}
                  </SubmitButton>
                  <SubmitButton size="sm" variant="secondary" name="decision" value="rejected">
                    {t("decisions.rejected")}
                  </SubmitButton>
                </div>
              </ActionForm>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("factsTitle")}</CardTitle>
              <CardDescription>{t("factsDescription")}</CardDescription>
            </CardHeader>
            <CardContent>
              <ActionForm action={saveItemFacts} className="gap-4">
                <input type="hidden" name="itemId" value={it.id} />
                <FactsFields idPrefix="facts" values={values} />
                <SubmitButton size="sm" variant="secondary" className="self-start">
                  {t("saveFacts")}
                </SubmitButton>
              </ActionForm>
            </CardContent>
          </Card>

          {(decisions.data ?? []).length ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("historyTitle")}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-col gap-2 text-sm">
                  {(decisions.data ?? []).map((d) => (
                    <li key={d.id}>
                      {t("historyLine", {
                        decision: t(`decisions.${d.decision}`),
                        when: formatDateTime(d.created_at),
                      })}
                      {d.notes ? <span className="text-muted-foreground"> · {d.notes}</span> : null}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
