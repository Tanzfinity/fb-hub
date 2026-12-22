import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { Grid3x3 } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { formatLongDate } from "@/core/time";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { cn } from "@/lib/utils";
import { addSkill } from "@/modules/staff/actions";
import { SkillHeader } from "@/modules/staff/components/skill-header";
import { WorkforceTabs } from "@/components/app-shell/section-tabs";
import { listTeam } from "@/core/people";
import { TableScroll } from "@/components/ui/table-scroll";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHead,
} from "@/components/ui/data-table";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("staff");
  return { title: t("tabs.skills") };
}

const CELL = {
  learning: "bg-info/12 text-info",
  competent: "bg-success/12 text-success",
  trainer: "bg-accent/20 text-foreground",
} as const;

export default async function SkillsMatrixPage({
  params,
}: PageProps<"/app/[orgSlug]/staff/skills">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  const t = await getTranslations("staff");
  const slug = ws.organisation.slug;
  const canManage = can(ws, "staff.manage");

  const supabase = await createClient();
  const [team, { data: skills }, { data: levels }] = await Promise.all([
    listTeam(ws),
    supabase
      .from("skills")
      .select("id, name")
      .eq("organisation_id", ws.organisation.id)
      .is("archived_at", null)
      .order("name"),
    fetchAll((from, to) =>
      supabase
        .from("staff_skills")
        .select("membership_id, skill_id, level")
        .eq("organisation_id", ws.organisation.id)
        .order("membership_id")
        .order("id")
        .range(from, to),
    ),
  ]);
  // RLS returns only rows the caller may see; without staff.view that is their own.
  const visible = can(ws, "staff.view")
    ? team.filter((m) => m.inReach)
    : team.filter((m) => m.membershipId === ws.membershipId);
  const level = new Map((levels ?? []).map((l) => [`${l.membership_id}:${l.skill_id}`, l.level]));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={formatLongDate(new Date())}
        title={t("skills.matrixTitle")}
        description={t("skills.matrixDescription")}
      />
      <WorkforceTabs ws={ws} />
      <Card>
        <CardContent className="pt-6">
          {!skills?.length ? (
            <EmptyState icon={Grid3x3} title={t("skills.none")} body={t("skills.noneHint")} />
          ) : (
            <TableScroll>
              <Table className="border-spacing-1">
                <caption className="sr-only">{t("skills.matrixTitle")}</caption>
                <TableHeader>
                  <tr>
                    <TableHead className="text-muted-foreground p-2">
                      {t("skills.person")}
                    </TableHead>
                    {skills.map((s) => (
                      <TableHead key={s.id} className="p-2 font-semibold">
                        {canManage ? (
                          <SkillHeader
                            orgSlug={slug}
                            skillId={s.id}
                            name={s.name}
                            labels={{
                              rename: t("skills.rename", { skill: s.name }),
                              newName: t("skills.newName", { skill: s.name }),
                              remove: t("skills.remove", { skill: s.name }),
                              removeConfirm: t("skills.removeConfirm", { skill: s.name }),
                              save: t("skills.save"),
                              removeButton: t("skills.removeButton"),
                              cancel: t("skills.cancel"),
                            }}
                          />
                        ) : (
                          s.name
                        )}
                      </TableHead>
                    ))}
                  </tr>
                </TableHeader>
                <TableBody>
                  {visible.map((m) => (
                    <TableRow key={m.membershipId}>
                      <TableRowHead className="border-b-0 p-2 whitespace-nowrap">
                        <Link
                          href={`/app/${slug}/staff/${m.membershipId}`}
                          className="hover:underline"
                        >
                          {m.name}
                        </Link>
                      </TableRowHead>
                      {skills.map((s) => {
                        const l = level.get(`${m.membershipId}:${s.id}`);
                        return (
                          <TableCell
                            key={s.id}
                            className={cn(
                              "rounded-md border-b-0 p-2 text-center text-xs font-semibold whitespace-nowrap",
                              l ? CELL[l] : "text-muted-foreground bg-surface-muted",
                            )}
                          >
                            {t(`skills.levels.${l ?? "none"}`)}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableScroll>
          )}
        </CardContent>
      </Card>
      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("skills.addTitle")}</CardTitle>
            <CardDescription>{t("skills.addDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={addSkill} className="sm:flex-row sm:items-end">
              <input type="hidden" name="orgSlug" value={slug} />
              <div className="flex-1">
                <Field id="skill-name" label={t("skills.name")}>
                  <Input
                    name="name"
                    required
                    minLength={2}
                    maxLength={80}
                    placeholder={t("skills.namePlaceholder")}
                  />
                </Field>
              </div>
              <SubmitButton>{t("skills.add")}</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
