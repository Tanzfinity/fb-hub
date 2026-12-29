import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { AuditsTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHead,
} from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/feedback";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { TableScroll } from "@/components/ui/table-scroll";
import { TintBox } from "@/components/ui/tint-box";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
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
    loaded(
      supabase
        .from("au_templates")
        .select("id, name, category, frequency, location_id, pass_mark, archived_at")
        .eq("organisation_id", ws.organisation.id)
        .order("archived_at", { nullsFirst: true })
        .order("name"),
    ),
    getCurrentProperty(ws),
  ]);
  const site = new Map(properties.map((p) => [p.id, p.name]));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("templates.title")}
        description={t("templates.intro")}
        actions={
          <Button asChild>
            <Link href={`${base}/new`}>{t("templates.new")}</Link>
          </Button>
        }
      />
      <AuditsTabs ws={ws} />

      <TintBox
        heading="h2"
        tone="peach"
        title={t("templates.title")}
        count={templates?.length ?? 0}
      >
        {(templates ?? []).length === 0 ? (
          <EmptyState title={t("templates.none")} body={t("templates.noneBody")} />
        ) : (
          <TableScroll label={t("templates.title")}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("templates.name")}</TableHead>
                  <TableHead>{t("templates.category")}</TableHead>
                  <TableHead>{t("templates.frequency")}</TableHead>
                  <TableHead>{t("templates.property")}</TableHead>
                  <TableHead>{t("templates.passMark")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(templates ?? []).map((tpl) => (
                  <TableRow key={tpl.id}>
                    <TableRowHead>
                      <Link
                        href={`${base}/${tpl.id}`}
                        className="inline-flex min-h-11 items-center underline-offset-4 hover:underline sm:min-h-0"
                      >
                        {tpl.name}
                      </Link>
                      {tpl.archived_at ? (
                        <span className="text-muted-foreground block text-xs font-normal">
                          {t("templates.archived")}
                        </span>
                      ) : null}
                    </TableRowHead>
                    <TableCell>{t(`categories.${tpl.category}`)}</TableCell>
                    <TableCell>{t(`frequencies.${tpl.frequency}`)}</TableCell>
                    <TableCell>
                      {tpl.location_id
                        ? (site.get(tpl.location_id) ?? "—")
                        : t("templates.allProperties")}
                    </TableCell>
                    <TableCell>{t("scorePct", { pct: tpl.pass_mark })}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableScroll>
        )}
      </TintBox>

      <ListRows
        title={t("templates.examplesTitle")}
        tone="cream"
        description={t("templates.examplesHint")}
      >
        {(Object.keys(EXAMPLE_TEMPLATES) as ExampleKey[]).map((key) => {
          const ex = EXAMPLE_TEMPLATES[key];
          return (
            <ListRow
              key={key}
              href={`${base}/new?example=${key}`}
              fullTitle
              title={ex.name}
              meta={ex.description}
              trailing={
                <span className="shrink-0 font-bold">
                  {t("templates.exampleCount", { count: ex.questions.length })}
                </span>
              }
            />
          );
        })}
      </ListRows>
    </div>
  );
}
