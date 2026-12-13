import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { ChevronRight, ClipboardList, Plus } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { formatLongDate } from "@/core/time";
import { AuditsTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { EXAMPLE_TEMPLATES, type ExampleKey } from "@/modules/audits/constants";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("audits.templates");
  return { title: t("title") };
}

export default async function AuditTemplatesPage({
  params,
}: PageProps<"/app/[orgSlug]/audits/templates">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "audits");
  if (!can(ws, "audits.manage")) notFound();
  const t = await getTranslations("audits");
  const base = `/app/${ws.organisation.slug}/audits/templates`;

  const supabase = await createClient();
  const [{ data: templates }, { properties }] = await Promise.all([
    supabase
      .from("au_templates")
      .select("id, name, category, frequency, location_id, pass_mark, archived_at")
      .eq("organisation_id", ws.organisation.id)
      .order("archived_at", { nullsFirst: true })
      .order("name"),
    getCurrentProperty(ws),
  ]);
  const site = new Map(properties.map((p) => [p.id, p.name]));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={formatLongDate(new Date())}
        title={t("templates.title")}
        description={t("templates.intro")}
        actions={
          <Button asChild variant="accent">
            <Link href={`${base}/new`}>
              <Plus aria-hidden />
              {t("templates.new")}
            </Link>
          </Button>
        }
      />
      <AuditsTabs ws={ws} />

      {(templates ?? []).length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title={t("templates.none")}
          body={t("templates.noneBody")}
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-border divide-y">
              {(templates ?? []).map((tpl) => (
                <li key={tpl.id}>
                  <Link
                    href={`${base}/${tpl.id}`}
                    className="hover:bg-surface-muted flex items-center gap-3 px-4 py-3 sm:px-6"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="truncate font-semibold">{tpl.name}</span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        <Badge tone="info">{t(`categories.${tpl.category}`)}</Badge>
                        <Badge>{t(`frequencies.${tpl.frequency}`)}</Badge>
                        {tpl.archived_at ? <Badge>{t("templates.archived")}</Badge> : null}
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {[
                          tpl.location_id
                            ? site.get(tpl.location_id)
                            : t("templates.allProperties"),
                          t("templates.passMarkShort", { mark: tpl.pass_mark }),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                    <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("templates.examplesTitle")}</CardTitle>
          <CardDescription>{t("templates.examplesHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-3 sm:grid-cols-3">
            {(Object.keys(EXAMPLE_TEMPLATES) as ExampleKey[]).map((key) => {
              const ex = EXAMPLE_TEMPLATES[key];
              return (
                <li key={key}>
                  <Link
                    href={`${base}/new?example=${key}`}
                    className="border-border hover:bg-surface-muted flex h-full flex-col gap-1 rounded-md border p-4"
                  >
                    <span className="font-semibold">{ex.name}</span>
                    <span className="text-muted-foreground text-sm">{ex.description}</span>
                    <span className="text-muted-foreground mt-auto pt-2 text-xs">
                      {t("templates.exampleCount", { count: ex.questions.length })}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
