import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ChevronRight, Search } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { listTeam } from "@/core/people";
import { can, getWorkspace } from "@/core/tenancy";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("app.search");
  return { title: t("title") };
}

type Hit = { href: string; title: string; detail?: string };

/** Escapes LIKE wildcards so a search for "50%" means the text "50%". */
const likeTerm = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * Searches what the user can already see. Every query runs as the signed-in
 * user, so RLS limits results to their organisation, modules and permissions.
 */
export default async function SearchPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/search">) {
  const { orgSlug } = await params;
  const { q: raw } = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("app.search");
  const tt = await getTranslations("tasks");
  const q = (typeof raw === "string" ? raw : "").trim().slice(0, 80);
  const base = `/app/${ws.organisation.slug}`;
  const m = ws.enabledModules;

  const groups: { key: string; hits: Hit[] }[] = [];
  if (q.length >= 2) {
    const supabase = await createClient();
    const term = likeTerm(q);
    const org = ws.organisation.id;
    const [tasks, sops, courses, templates, team] = await Promise.all([
      m.has("tasks")
        ? supabase
            .from("tasks")
            .select("id, title, status")
            .eq("organisation_id", org)
            .ilike("title", term)
            .limit(8)
        : null,
      m.has("sop_library")
        ? supabase
            .from("sop_documents")
            .select("id, title")
            .eq("organisation_id", org)
            .is("archived_at", null)
            .ilike("title", term)
            .limit(8)
        : null,
      m.has("training")
        ? supabase
            .from("courses")
            .select("id, title")
            .eq("organisation_id", org)
            .is("archived_at", null)
            .ilike("title", term)
            .limit(8)
        : null,
      m.has("daily_operations")
        ? supabase
            .from("checklist_templates")
            .select("id, name")
            .eq("organisation_id", org)
            .is("archived_at", null)
            .ilike("name", term)
            .limit(8)
        : null,
      m.has("staff") && can(ws, "staff.view") ? listTeam(ws) : null,
    ]);
    const needle = q.toLowerCase();
    groups.push(
      {
        key: "tasks",
        hits: (tasks?.data ?? []).map((x) => ({
          href: `${base}/tasks/${x.id}`,
          title: x.title,
          detail: tt(`statuses.${x.status}`),
        })),
      },
      {
        key: "procedures",
        hits: (sops?.data ?? []).map((x) => ({ href: `${base}/sops/${x.id}`, title: x.title })),
      },
      {
        key: "courses",
        hits: (courses?.data ?? []).map((x) => ({
          href:
            can(ws, "training.manage") || can(ws, "training.assign")
              ? `${base}/training/courses/${x.id}`
              : `${base}/training`,
          title: x.title,
        })),
      },
      {
        key: "checklists",
        hits: (templates?.data ?? []).map((x) => ({
          href: can(ws, "checklists.manage")
            ? `${base}/checklists/templates/${x.id}`
            : `${base}/checklists`,
          title: x.name,
        })),
      },
      {
        key: "people",
        hits: (team ?? [])
          .filter(
            (p) =>
              p.name.toLowerCase().includes(needle) ||
              (p.email ?? "").toLowerCase().includes(needle),
          )
          .slice(0, 8)
          .map((p) => ({
            href: `${base}/staff/${p.membershipId}`,
            title: p.name,
            detail: p.roleName,
          })),
      },
    );
  }
  const found = groups.filter((g) => g.hits.length > 0);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader title={t("title")} />
      <form role="search" className="relative">
        <label htmlFor="search-page-input" className="sr-only">
          {t("label")}
        </label>
        <Search
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2"
          aria-hidden
        />
        <input
          id="search-page-input"
          name="q"
          type="search"
          defaultValue={q}
          minLength={2}
          maxLength={80}
          autoFocus={!q}
          placeholder={t("placeholder")}
          className="border-input bg-surface focus-visible:border-primary h-12 w-full rounded-sm border-[1.5px] pr-4 pl-11 text-base"
        />
      </form>
      {q.length < 2 ? (
        <p className="text-muted-foreground text-sm">{t("hint")}</p>
      ) : found.length === 0 ? (
        <Card>
          <EmptyState icon={Search} title={t("none", { q })} body={t("noneHint")} />
        </Card>
      ) : (
        found.map((g) => (
          <Card key={g.key}>
            <CardHeader>
              <CardTitle>{t(`groups.${g.key}`)}</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="divide-border flex flex-col divide-y">
                {g.hits.map((h) => (
                  <li key={h.href + h.title}>
                    <Link
                      href={h.href}
                      className="hover:bg-background -mx-3 flex items-center gap-3 rounded-md px-3 py-2.5"
                    >
                      <span className="min-w-0 flex-1 truncate font-medium">{h.title}</span>
                      {h.detail ? (
                        <span className="text-muted-foreground text-sm">{h.detail}</span>
                      ) : null}
                      <ChevronRight className="text-muted-foreground size-4" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
