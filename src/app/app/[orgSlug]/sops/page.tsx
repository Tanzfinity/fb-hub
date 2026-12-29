import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { BookOpen, Plus } from "lucide-react";
import { Suspense } from "react";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { PageHeader } from "@/components/app-shell/page-header";
import { NeedsFromPage } from "@/components/app-shell/needs-from-page";
import { getActionItems } from "@/components/action-centre/action-list";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { TintBox } from "@/components/ui/tint-box";
import { addPolicyPack } from "@/modules/hr/policy-pack/actions";
import { POLICIES } from "@/modules/hr/policy-pack/policies";
import { EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate } from "@/core/time";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("sops");
  return { title: t("title") };
}

const STATUS_TONE = {
  draft: "neutral",
  in_review: "warning",
  rejected: "danger",
  published: "success",
} as const;

export default async function SopLibraryPage({ params }: PageProps<"/app/[orgSlug]/sops">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "sop_library");
  const t = await getTranslations("sops");
  const th = await getTranslations("hr.policies");
  const base = `/app/${ws.organisation.slug}/sops`;
  const editor = can(ws, "sops.edit") || can(ws, "sops.approve");

  // The HR policy drafts, for editors in a business with HR & Pay, until all of them are here.
  const mayAddPolicies = can(ws, "sops.edit") && ws.enabledModules.has("hr_pay");

  const supabase = await createClient();
  const [
    { data: docs },
    { data: categories },
    { data: versions },
    actionItems,
    { count: policies },
  ] = await Promise.all([
    loaded(
      supabase
        .from("sop_documents")
        .select("id, title, category_id, current_version_id, review_due_on")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null)
        .order("title"),
    ),
    loaded(
      supabase
        .from("sop_categories")
        .select("id, name")
        .eq("organisation_id", ws.organisation.id)
        .order("name"),
    ),
    loaded(
      supabase
        .from("sop_versions")
        .select("id, document_id, version_no, status, published_at, submitted_at")
        .eq("organisation_id", ws.organisation.id)
        .in("status", editor ? ["published", "draft", "in_review", "rejected"] : ["published"]),
    ),
    getActionItems(ws),
    mayAddPolicies
      ? loaded(
          supabase
            .from("sop_documents")
            .select("id", { count: "exact", head: true })
            .eq("organisation_id", ws.organisation.id)
            .not("starter_key", "is", null),
        )
      : { count: null },
  ]);

  const toRead = new Set(
    (actionItems ?? []).filter((a) => a.kind === "sop_acknowledgement").map((a) => a.ref_id),
  );
  const published = new Map(
    (versions ?? []).filter((v) => v.status === "published").map((v) => [v.document_id, v]),
  );
  const working = (versions ?? []).filter((v) => v.status !== "published");
  const catName = new Map((categories ?? []).map((c) => [c.id, c.name]));
  const docTitle = new Map((docs ?? []).map((d) => [d.id, d.title]));

  const groups = new Map<string, NonNullable<typeof docs>>();
  for (const d of (docs ?? []).filter((d) => published.has(d.id))) {
    const k = d.category_id
      ? (catName.get(d.category_id) ?? t("uncategorised"))
      : t("uncategorised");
    groups.set(k, [...(groups.get(k) ?? []), d]);
  }

  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={null}>
        <NeedsFromPage ws={ws} />
      </Suspense>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          can(ws, "sops.edit") ? (
            <Button asChild>
              <Link href={`${base}/new`}>
                <Plus aria-hidden />
                {t("new")}
              </Link>
            </Button>
          ) : undefined
        }
      />

      {mayAddPolicies && policies !== null && policies < POLICIES.length ? (
        <TintBox
          heading="h2"
          tone="cream"
          title={th("title")}
          description={th("hint", { n: POLICIES.length })}
          action={
            <ActionForm action={addPolicyPack}>
              <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
              <SubmitButton size="md" variant="secondary">
                {th("add")}
              </SubmitButton>
            </ActionForm>
          }
        />
      ) : null}

      {editor && working.length > 0 ? (
        <ListRows title={t("workingCopies")} count={working.length} tone="mauve">
          {working.map((v) => (
            <ListRow
              key={v.id}
              href={`${base}/${v.document_id}`}
              title={docTitle.get(v.document_id)}
              fullTitle
              meta={t("versionShort", { number: v.version_no })}
              status={{
                label: t(`statuses.${v.status}`),
                tone: STATUS_TONE[v.status as keyof typeof STATUS_TONE] ?? "neutral",
              }}
            />
          ))}
        </ListRows>
      ) : null}

      {groups.size === 0 ? (
        <Card>
          <EmptyState
            icon={BookOpen}
            title={t("empty")}
            body={can(ws, "sops.edit") ? t("emptyEditor") : t("emptyStaff")}
          />
        </Card>
      ) : (
        <ListRows title={t("libraryTitle")} count={published.size}>
          {[...groups.entries()].flatMap(([group, items]) =>
            items.map((d) => {
              const v = published.get(d.id)!;
              return (
                <ListRow
                  key={d.id}
                  href={`${base}/${d.id}`}
                  title={d.title}
                  fullTitle
                  meta={`${group} · ${t("versionPublished", {
                    number: v.version_no,
                    date: formatDate(v.published_at),
                  })}`}
                  status={toRead.has(v.id) ? { label: t("toRead"), tone: "warning" } : undefined}
                />
              );
            }),
          )}
        </ListRows>
      )}
    </div>
  );
}
