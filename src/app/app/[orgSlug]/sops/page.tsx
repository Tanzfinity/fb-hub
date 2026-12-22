import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { BookOpen, ChevronRight, PenLine, Plus } from "lucide-react";
import { Suspense } from "react";
import { PageHeader } from "@/components/app-shell/page-header";
import { TabCountsFromPage } from "@/components/app-shell/tab-counts-from-page";
import { getActionItems } from "@/components/action-centre/action-list";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FeatureCard } from "@/components/ui/feature-card";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatLongDate } from "@/core/time";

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
  const base = `/app/${ws.organisation.slug}/sops`;
  const editor = can(ws, "sops.edit") || can(ws, "sops.approve");

  const supabase = await createClient();
  const [{ data: docs }, { data: categories }, { data: versions }, actionItems] = await Promise.all(
    [
      supabase
        .from("sop_documents")
        .select("id, title, category_id, current_version_id, review_due_on")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null)
        .order("title"),
      supabase
        .from("sop_categories")
        .select("id, name")
        .eq("organisation_id", ws.organisation.id)
        .order("name"),
      supabase
        .from("sop_versions")
        .select("id, document_id, version_no, status, published_at, submitted_at")
        .eq("organisation_id", ws.organisation.id)
        .in("status", editor ? ["published", "draft", "in_review", "rejected"] : ["published"]),
      getActionItems(ws),
    ],
  );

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
        <TabCountsFromPage ws={ws} />
      </Suspense>
      <PageHeader
        kicker={formatLongDate(new Date())}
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

      {editor && working.length > 0 ? (
        <FeatureCard strip={2} icon={<PenLine />} title={t("workingCopies")}>
          <ul className="divide-border flex flex-col divide-y">
            {working.map((v) => (
              <li key={v.id}>
                <Link
                  href={`${base}/${v.document_id}`}
                  className="hover:bg-surface-muted -mx-3 flex items-center gap-3 rounded-md px-3 py-3"
                >
                  <span className="flex-1 font-semibold">{docTitle.get(v.document_id)}</span>
                  <span className="text-muted-foreground text-sm">
                    {t("versionShort", { number: v.version_no })}
                  </span>
                  <Badge tone={STATUS_TONE[v.status as keyof typeof STATUS_TONE] ?? "neutral"}>
                    {t(`statuses.${v.status}`)}
                  </Badge>
                  <ChevronRight className="text-muted-foreground size-4" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </FeatureCard>
      ) : null}

      {groups.size === 0 ? (
        <Card>
          <EmptyState
            icon={BookOpen}
            title={t("empty")}
            body={can(ws, "sops.edit") ? t("emptyEditor") : t("emptyStaff")}
            action={
              can(ws, "sops.edit") ? (
                <Button asChild>
                  <Link href={`${base}/new`}>
                    <Plus aria-hidden />
                    {t("new")}
                  </Link>
                </Button>
              ) : null
            }
          />
        </Card>
      ) : (
        [...groups.entries()].map(([group, items]) => (
          <section key={group} className="flex flex-col gap-3">
            <h2 className="eyebrow">{group}</h2>
            <Card>
              <CardContent className="pt-3 sm:pt-3">
                <ul className="divide-border flex flex-col divide-y">
                  {items.map((d) => {
                    const v = published.get(d.id)!;
                    return (
                      <li key={d.id}>
                        <Link
                          href={`${base}/${d.id}`}
                          className="hover:bg-surface-muted -mx-3 flex items-center gap-3 rounded-md px-3 py-3"
                        >
                          <BookOpen className="text-primary size-5 shrink-0" aria-hidden />
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="font-semibold">{d.title}</span>
                            <span className="text-muted-foreground text-sm">
                              {t("versionPublished", {
                                number: v.version_no,
                                date: formatDate(v.published_at),
                              })}
                            </span>
                          </span>
                          {toRead.has(v.id) ? <Badge tone="warning">{t("toRead")}</Badge> : null}
                          <ChevronRight className="text-muted-foreground size-4" aria-hidden />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
          </section>
        ))
      )}
    </div>
  );
}
