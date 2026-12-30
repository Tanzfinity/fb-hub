import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import type { ChangeRow } from "@/modules/hr/changes";
import { OpenChangeForm } from "@/modules/hr/components/change-forms";
import { PlanHeader } from "@/modules/hr/components/plan-header";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.plan.titles");
  return { title: t("changes") };
}

/**
 * The plans this person is listed on, and no others: no total and no word about the rest. The same
 * page for every holder of hr.cases, whether or not a plan exists.
 */
export default async function ChangesPage({
  params,
}: PageProps<"/app/[orgSlug]/staff/hr-plan/changes">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  requireModule(ws, "hr_pay");
  if (!can(ws, "hr.cases")) notFound();
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/staff/hr-plan/changes`;
  if (!twoStepOk(ws)) {
    return (
      <div className="flex flex-col gap-6">
        <PlanHeader ws={ws} page="changes" />
        <MfaRequired next={base} />
      </div>
    );
  }
  const t = await getTranslations("hr.changes");
  const supabase = await createClient();
  const [{ data, error }, { properties }, on] = await Promise.all([
    supabase.rpc("hr_changes", { p_org: ws.organisation.id }),
    getCurrentProperty(ws),
    supabase.rpc("hr_changes_on", { p_org: ws.organisation.id }),
  ]);
  const all = data as unknown as ChangeRow[] | null;
  const list = (state: ChangeRow["state"]) => all?.filter((c) => c.state === state) ?? [];
  const rows = (some: ChangeRow[]) =>
    some.map((c) => (
      <ListRow
        key={c.id}
        href={`${base}/${c.id}`}
        // Opening one is written in its log, so nothing may open it ahead.
        linkProps={{ prefetch: false }}
        fullTitle
        phoneFit
        title={c.title ?? t(`kinds.${c.kind}`)}
        meta={[
          c.title ? t(`kinds.${c.kind}`) : null,
          c.closed_on
            ? t("closedOn", { date: formatDate(c.closed_on) })
            : t("openedOn", { date: formatDate(c.opened_on) }),
          c.location ?? t("everywhere"),
          c.next_on ? t("nextOn", { date: formatDate(c.next_on) }) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        status={c.new ? { label: t("new"), tone: "accent" } : undefined}
      />
    ));
  const open = list("open");
  const closed = list("closed");

  return (
    <div className="flex flex-col gap-6">
      <PlanHeader ws={ws} page="changes" />
      {error || !all ? (
        <Alert tone="danger">{t("failed")}</Alert>
      ) : (
        <>
          {on.data === false ? (
            <Alert tone="info" live={false}>
              {t("off")}
            </Alert>
          ) : null}
          {open.length ? (
            <ListRows title={t("openTitle")} count={open.length}>
              {rows(open)}
            </ListRows>
          ) : (
            <EmptyState title={t("none")} body={t("noneHint")} />
          )}
          {on.data === false ? null : (
            <TintBox heading="h2" tone="cream" title={t("add.title")}>
              <OpenRows>
                <OpenRow title={t("add.row")} meta={t("add.hint")}>
                  <OpenChangeForm
                    orgSlug={slug}
                    locations={properties.map(({ id, name }) => ({ id, name }))}
                    everywhere={can(ws, "locations.access_all")}
                  />
                </OpenRow>
              </OpenRows>
            </TintBox>
          )}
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
