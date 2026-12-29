import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { can, getWorkspace } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { AddApplicantForm } from "@/modules/hr/hiring/components/applicant-forms";
import { HiringBoard } from "@/modules/hr/hiring/components/board";
import { getHiringWorkspace, HiringFrame, readHiring } from "@/modules/hr/hiring/frame";
import { payRange, type Results } from "@/modules/hr/hiring/shared";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.hiring");
  return { title: t("title") };
}

/** The applicants of one vacancy on a board (drawing 1). A person moves each card; the app only counts. */
export default async function HiringPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/staff/hiring">) {
  const [{ orgSlug }, sp] = await Promise.all([params, searchParams]);
  const own = await getWorkspace(orgSlug);
  // Somebody who only approves vacancies has no applicants to see.
  if (!can(own, "hr.hire") && can(own, "hr.approve"))
    redirect(`/app/${own.organisation.slug}/staff/hiring/vacancies`);
  const ws = await getHiringWorkspace(orgSlug, "applicants");
  const t = await getTranslations("hr.hiring");
  const base = `/app/${ws.organisation.slug}/staff/hiring`;
  const supabase = await createClient();
  const [data, sources] = await Promise.all([
    readHiring(ws),
    ws.user.aal === "aal2"
      ? supabase.rpc("hr_hiring_results", { p_org: ws.organisation.id })
      : null,
  ]);
  const { vacancies: v, board: b } = data;
  if (!v || !b)
    return (
      <HiringFrame ws={ws} tab="applicants" data={data}>
        {null}
      </HiringFrame>
    );
  const withPeople = new Set(b.applicants.map((a) => a.vacancy_id));
  const shown = v.vacancies.filter(
    (x) => x.state === "open" || (withPeople.has(x.id) && x.state !== "asked"),
  );
  const chosen = shown.find((x) => x.id === sp.vacancy) ?? shown[0];
  const applicants = chosen ? b.applicants.filter((a) => a.vacancy_id === chosen.id) : [];
  const done = applicants.filter((a) => a.stage === "not_this_time" || a.stage === "withdrew");
  const pay = chosen ? payRange(chosen) : null;
  const results = (sources?.data ?? null) as unknown as Results | null;
  const open = v.vacancies.filter((x) => x.state === "open");
  return (
    <HiringFrame ws={ws} tab="applicants" data={data}>
      {shown.length > 1 ? (
        <LinkTabs
          label={t("vacancies.choose")}
          tabs={shown.map((x) => ({
            href: `${base}?vacancy=${x.id}`,
            label: `${x.job}, ${x.department ?? x.location}`,
            active: x.id === chosen?.id,
          }))}
        />
      ) : null}
      {chosen ? (
        <>
          <p>
            <span className="font-bold">{chosen.job}</span>,{" "}
            {[
              t("vacancies.places", { count: chosen.places }),
              chosen.department ? `${chosen.department}, ${chosen.location}` : chosen.location,
              pay && chosen.pay_per ? t(`pay.${chosen.pay_per}`, { pay }) : null,
            ]
              .filter(Boolean)
              .join(", ")}
            .{" "}
            {chosen.decided_by && chosen.decided_at
              ? `${t("vacancies.approvedBy", { name: chosen.decided_by, date: formatDate(chosen.decided_at) })} `
              : null}
            {t("vacancies.filledOf", { hired: chosen.hired, places: chosen.places })}
          </p>
          <HiringBoard
            key={chosen.id}
            orgSlug={ws.organisation.slug}
            applicants={applicants}
            open={chosen.state === "open"}
          />
          {done.length ? (
            <ListRows title={t("board.done")} count={done.length} tone="cream">
              {done.map((a) => (
                <ListRow
                  key={a.id}
                  href={`${base}/${a.id}`}
                  linkProps={{ prefetch: false }}
                  title={a.name}
                  meta={a.decided_on ? formatDate(a.decided_on) : undefined}
                  status={{ label: t(`stages.${a.stage}`), tone: "neutral" }}
                  fullTitle
                  phoneFit
                />
              ))}
            </ListRows>
          ) : null}
        </>
      ) : (
        <EmptyState title={t("board.none")} body={t("board.noneHint")} />
      )}
      {open.length ? (
        <TintBox heading="h2" tone="cream" title={t("add.title")} id="add" className="scroll-mt-24">
          <OpenRows>
            <OpenRow title={t("add.row")} meta={t("add.hint")} open={sp.add === "1"}>
              <AddApplicantForm
                orgSlug={ws.organisation.slug}
                vacancies={open.map((x) => ({
                  id: x.id,
                  name: `${x.job}, ${x.department ?? x.location}`,
                }))}
                chosen={chosen?.state === "open" ? chosen.id : open[0]!.id}
              />
            </OpenRow>
          </OpenRows>
        </TintBox>
      ) : null}
      <div className="grid gap-6 md:grid-cols-2">
        <TintBox
          heading="h2"
          tone="mauve"
          title={t("sources.title")}
          count={t("results.window", { months: results?.on ? results.months : 12 })}
        >
          {!results || sources?.error ? (
            <BoxBody>{t("failed")}</BoxBody>
          ) : results.on && results.sources.length ? (
            <FactRows
              phoneFit
              facts={results.sources.map((s) => ({
                label: t(`sources.${s.source}`),
                value: s.applicants,
              }))}
            />
          ) : (
            <BoxBody>{t("results.none")}</BoxBody>
          )}
        </TintBox>
        <TintBox heading="h2" tone="peach" title={t("details.title")}>
          <FactRows
            facts={[
              { label: t("details.deleted"), value: t("details.after", { months: b.months }) },
            ]}
          />
          <BoxBody>
            <p className="text-muted-foreground text-sm">{t("details.hint")}</p>
            {can(ws, "hr.view") ? (
              <Link
                href={`/app/${ws.organisation.slug}/staff/hr-setup`}
                className="text-accent-text inline-flex min-h-11 items-center self-start font-bold"
              >
                <span>
                  {t("details.change")}
                  <span className="sr-only">, {t("details.title")}</span>
                </span>
              </Link>
            ) : null}
          </BoxBody>
        </TintBox>
      </div>
      <p className="text-muted-foreground text-sm">{t("person.decides")}</p>
    </HiringFrame>
  );
}
