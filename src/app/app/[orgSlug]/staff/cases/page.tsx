import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { WorkforceTabs } from "@/components/app-shell/section-tabs";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { listTeam } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { OpenCaseForm } from "@/modules/hr/cases/components/case-forms";
import type { CaseRow } from "@/modules/hr/cases/shared";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.cases");
  return { title: t("title") };
}

/**
 * The cases this person handles, and no others: no total, no names, no word about the rest. The
 * same page for every holder of hr.cases, whether or not a case exists.
 */
export default async function CasesPage({ params }: PageProps<"/app/[orgSlug]/staff/cases">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  requireModule(ws, "hr_pay");
  if (!can(ws, "hr.cases")) notFound();
  const t = await getTranslations("hr.cases");
  const slug = ws.organisation.slug;
  const header = (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <WorkforceTabs ws={ws} />
    </>
  );
  if (!twoStepOk(ws)) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <MfaRequired next={`/app/${slug}/staff/cases`} />
      </div>
    );
  }
  const supabase = await createClient();
  const [{ data, error }, team, { properties }] = await Promise.all([
    supabase.rpc("hr_cases_list", { p_org: ws.organisation.id }),
    listTeam(ws),
    getCurrentProperty(ws),
  ]);
  const answer = data as { on: boolean; cases: CaseRow[] } | null;
  const place = new Map(properties.map((p) => [p.id, p.name]));
  const rows = (list: CaseRow[]) =>
    list.map((c) => (
      <ListRow
        key={c.id}
        href={`/app/${slug}/staff/cases/${c.id}`}
        // Opening one is written in its log, so nothing may open it ahead.
        linkProps={{ prefetch: false }}
        fullTitle
        phoneFit
        title={t(`kinds.${c.kind}`)}
        meta={[
          c.closed_on
            ? t("closedOn", { date: formatDate(c.closed_on) })
            : t("openedOn", { date: formatDate(c.opened_on) }),
          c.location_id ? place.get(c.location_id) : null,
          c.nameless ? t("nameless") : null,
          c.next_on ? t("nextOn", { date: formatDate(c.next_on) }) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        status={c.new ? { label: t("new"), tone: "accent" } : undefined}
      />
    ));
  const open = answer?.cases.filter((c) => c.state === "open") ?? [];
  const closed = answer?.cases.filter((c) => c.state === "closed") ?? [];

  return (
    <div className="flex flex-col gap-6">
      {header}
      {error || !answer ? (
        <Alert tone="danger">{t("failed")}</Alert>
      ) : (
        <>
          {answer.on ? null : (
            <Alert tone="info" live={false}>
              {t("off")}
            </Alert>
          )}
          {open.length ? (
            <ListRows title={t("openTitle")} count={open.length}>
              {rows(open)}
            </ListRows>
          ) : (
            <EmptyState title={t("none")} body={t("noneHint")} />
          )}
          {answer.on ? (
            <TintBox heading="h2" tone="cream" title={t("add.title")}>
              <OpenRows>
                <OpenRow title={t("add.row")} meta={t("add.hint")}>
                  <OpenCaseForm
                    orgSlug={slug}
                    colleagues={team
                      .filter((m) => m.userId !== ws.user.id)
                      .map((m) => ({ userId: m.userId, name: m.name, role: m.roleName }))}
                    locations={properties.map(({ id, name }) => ({ id, name }))}
                    everywhere={can(ws, "locations.access_all")}
                  />
                </OpenRow>
              </OpenRows>
            </TintBox>
          ) : null}
          {closed.length ? (
            <ListRows title={t("closedTitle")} count={closed.length} tone="mauve">
              {rows(closed)}
            </ListRows>
          ) : null}
        </>
      )}
    </div>
  );
}
