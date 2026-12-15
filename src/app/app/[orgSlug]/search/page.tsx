import type { Metadata } from "next";
import { formatLongDate } from "@/core/time";
import { getTranslations } from "next-intl/server";
import { BookOpen, ClipboardCheck, Search, SquareCheckBig, UserRound } from "lucide-react";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { SearchField } from "@/components/ui/search-field";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { listTeam } from "@/core/people";
import { can, getWorkspace } from "@/core/tenancy";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("app.search");
  return { title: t("title") };
}

type Hit = { href: string; title: string; detail?: string };

/** One icon per kind of result, as in the menu. */
const GROUP_ICONS = {
  tasks: SquareCheckBig,
  procedures: BookOpen,
  checklists: ClipboardCheck,
  people: UserRound,
} as const;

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

  const groups: { key: keyof typeof GROUP_ICONS; hits: Hit[] }[] = [];
  if (q.length >= 2) {
    const supabase = await createClient();
    const term = likeTerm(q);
    const org = ws.organisation.id;
    const [tasks, sops, templates, team] = await Promise.all([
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
      <PageHeader kicker={formatLongDate(new Date())} title={t("title")} />
      <form role="search">
        <SearchField
          id="search-page-input"
          label={t("label")}
          hideLabel
          name="q"
          defaultValue={q}
          minLength={2}
          maxLength={80}
          autoFocus={!q}
          placeholder={t("placeholder")}
          enterKeyHint="search"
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
          <section key={g.key} aria-labelledby={`search-${g.key}`} className="flex flex-col gap-2">
            <h2 id={`search-${g.key}`} className="eyebrow px-1">
              {t(`groups.${g.key}`)}
            </h2>
            <ListRows>
              {g.hits.map((h) => (
                <ListRow
                  key={h.href + h.title}
                  href={h.href}
                  icon={GROUP_ICONS[g.key]}
                  title={h.title}
                  meta={h.detail}
                />
              ))}
            </ListRows>
          </section>
        ))
      )}
    </div>
  );
}
