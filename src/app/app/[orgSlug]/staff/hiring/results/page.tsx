import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { formatDate } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { getHiringWorkspace, HiringFrame, readHiring } from "@/modules/hr/hiring/frame";
import { canShare, type Results } from "@/modules/hr/hiring/shared";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.hiring");
  return { title: t("title") };
}

/** Where applicants came from and how long vacancies took. Counts of what happened, no names. */
export default async function ResultsPage({
  params,
}: PageProps<"/app/[orgSlug]/staff/hiring/results">) {
  const { orgSlug } = await params;
  const ws = await getHiringWorkspace(orgSlug, "results");
  const t = await getTranslations("hr.hiring");
  const supabase = await createClient();
  const [data, answer] = await Promise.all([
    readHiring(ws),
    ws.user.aal === "aal2"
      ? supabase.rpc("hr_hiring_results", { p_org: ws.organisation.id })
      : null,
  ]);
  const r = (answer?.data ?? null) as unknown as Results | null;
  const months = r?.on ? r.months : 12;
  return (
    <HiringFrame ws={ws} tab="results" data={data}>
      {!r && !data.failed ? <Alert tone="danger">{t("failed")}</Alert> : null}
      {r?.on ? (
        r.sources.length || r.filled.length ? (
          <>
            {r.sources.length ? (
              <ListRows
                title={t("sources.title")}
                count={t("results.window", { months })}
                tone="mauve"
                description={t("results.hint")}
              >
                {r.sources.map((s) => (
                  <ListRow
                    key={s.source}
                    title={t(`sources.${s.source}`)}
                    meta={
                      canShare(s.applicants) && s.hired
                        ? t("results.share", { count: Math.round((s.hired / s.applicants) * 100) })
                        : undefined
                    }
                    trailing={
                      <span className="font-bold tabular-nums">
                        {t("results.line", { applicants: s.applicants, hired: s.hired })}
                      </span>
                    }
                    fullTitle
                    phoneFit
                  />
                ))}
              </ListRows>
            ) : null}
            {r.filled.length ? (
              <ListRows title={t("results.filled")} count={r.filled.length} tone="cream">
                {r.filled.map((f) => (
                  <ListRow
                    key={f.id}
                    title={f.job}
                    meta={`${t("vacancies.places", { count: f.places })} · ${formatDate(f.ended_on)}`}
                    trailing={
                      <span className="font-bold">{t("results.days", { count: f.days })}</span>
                    }
                    fullTitle
                    phoneFit
                  />
                ))}
              </ListRows>
            ) : null}
          </>
        ) : (
          <EmptyState title={t("results.none")} body={t("results.noneHint")} />
        )
      ) : null}
    </HiringFrame>
  );
}
