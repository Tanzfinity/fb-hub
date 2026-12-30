import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { ListRow, ListRows, type RowStatus } from "@/components/ui/list-row";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { undecided, type AccidentRow } from "@/modules/hr/accidents/shared";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.accidents");
  return { title: t("title") };
}

/** Everybody who was hurt, for hr.view at the properties they reach. Opening it is in the HR access log. */
export default async function AccidentsPage({
  params,
}: PageProps<"/app/[orgSlug]/issues/accidents">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "incidents");
  requireModule(ws, "hr_pay");
  if (!can(ws, "hr.view")) notFound();
  const t = await getTranslations("hr.accidents");
  const base = `/app/${ws.organisation.slug}/issues`;
  const header = (
    <PageHeader
      back={{ href: base, label: t("issues") }}
      title={t("title")}
      description={t("description")}
    />
  );
  if (!twoStepOk(ws)) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <MfaRequired next={`${base}/accidents`} />
      </div>
    );
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hr_accidents_list", { p_org: ws.organisation.id });
  const answer = data as unknown as { on: boolean; accidents: AccidentRow[] } | null;
  const today = londonToday();
  const status = (a: AccidentRow): RowStatus | undefined =>
    undecided(a)
      ? a.report_by && a.report_by < today
        ? { label: t("late", { date: formatDate(a.report_by) }), tone: "danger" }
        : { label: t("by", { date: formatDate(a.report_by) }), tone: "warning" }
      : a.report_choice === "reported"
        ? { label: t("choices.reported"), tone: "success" }
        : undefined;
  const rows = (list: AccidentRow[]) =>
    list.map((a) => (
      <ListRow
        key={a.id}
        href={`${base}/accidents/${a.id}`}
        linkProps={{ prefetch: false }}
        fullTitle
        phoneFit
        title={a.person_name}
        meta={[formatDate(a.happened_on), a.location, t(`days.${a.days_off}`)]
          .filter(Boolean)
          .join(" · ")}
        status={status(a)}
      />
    ));
  const waiting = answer?.accidents.filter(undecided) ?? [];
  const others = answer?.accidents.filter((a) => !undecided(a)) ?? [];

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
          {waiting.length ? (
            <ListRows title={t("waiting")} count={waiting.length} description={t("waitingHint")}>
              {rows(waiting)}
            </ListRows>
          ) : null}
          {others.length ? (
            <ListRows title={t("all")} count={others.length} tone="mauve">
              {rows(others)}
            </ListRows>
          ) : waiting.length ? null : (
            <EmptyState title={t("none")} body={t("noneHint")} />
          )}
        </>
      )}
    </div>
  );
}
