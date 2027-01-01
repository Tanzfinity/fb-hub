import "server-only";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CalendarDays, ClipboardList, MailQuestion, Users } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import { StatTile, StatTileRow } from "@/components/ui/stat-tile";
import { can, getWorkspace, requireModule, type Workspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { figures, type Board, type Vacancies } from "./shared";

export type HiringTab = "applicants" | "vacancies" | "page" | "results";
const PATHS: Record<HiringTab, string> = {
  applicants: "",
  vacancies: "/vacancies",
  page: "/job-page",
  results: "/results",
};

/** The way into every hiring page: Staff and HR & Pay on, and hr.hire (or hr.approve / hr.view where it says so). */
export async function getHiringWorkspace(orgSlug: string, tab: HiringTab | "applicant") {
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  requireModule(ws, "hr_pay");
  const allowed =
    can(ws, "hr.hire") ||
    (tab === "vacancies" && can(ws, "hr.approve")) ||
    (tab === "page" && can(ws, "hr.view"));
  if (!allowed) notFound();
  return ws;
}

type On<T> = Extract<T, { on: true }>;
export type HiringData = {
  vacancies: On<Vacancies> | null;
  board: On<Board> | null;
  /** Hiring isn't switched on in HR settings. */
  off: boolean;
  /** A read failed: said on the page, never shown as "nothing here". */
  failed: boolean;
};

export async function readHiring(ws: Workspace): Promise<HiringData> {
  const none = { vacancies: null, board: null, off: false, failed: false };
  if (!twoStepOk(ws)) return none;
  const supabase = await createClient();
  const [v, b] = await Promise.all([
    can(ws, "hr.hire") || can(ws, "hr.approve")
      ? supabase.rpc("hr_vacancies_list", { p_org: ws.organisation.id })
      : null,
    can(ws, "hr.hire") ? supabase.rpc("hr_applicants_board", { p_org: ws.organisation.id }) : null,
  ]);
  const vacancies = (v?.data ?? null) as unknown as Vacancies | null;
  const board = (b?.data ?? null) as unknown as Board | null;
  return {
    vacancies: vacancies?.on ? vacancies : null,
    board: board?.on ? board : null,
    off: vacancies?.on === false || board?.on === false,
    failed: !!(v?.error || b?.error) || (!!v && !vacancies) || (!!b && !board),
  };
}

/** Title, the four figures and the tabs, then the page's own part (drawing 1). */
export async function HiringFrame({
  ws,
  tab,
  data,
  children,
}: {
  ws: Workspace;
  tab: HiringTab;
  data: HiringData;
  children: React.ReactNode;
}) {
  const t = await getTranslations("hr.hiring");
  const base = `/app/${ws.organisation.slug}/staff/hiring`;
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} description={t("description")} />
        <MfaRequired next={`${base}${PATHS[tab]}`} />
      </div>
    );
  const hire = can(ws, "hr.hire");
  const tabs = (Object.keys(PATHS) as HiringTab[]).filter((k) =>
    k === "vacancies"
      ? hire || can(ws, "hr.approve")
      : k === "page"
        ? hire || can(ws, "hr.view")
        : hire,
  );
  const f =
    data.vacancies && data.board
      ? figures(data.vacancies.vacancies, data.board.applicants, data.board.today)
      : null;
  const days = (list: string[]) => list.map((d) => formatDate(d).slice(0, 5)).join(", ");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          hire && !data.off && !data.failed ? (
            <>
              <Button asChild variant="secondary">
                <Link href={`${base}?add=1#add`}>{t("addApplicant")}</Link>
              </Button>
              <Button asChild>
                <Link href={`${base}/vacancies?ask=1#ask`}>{t("askVacancy")}</Link>
              </Button>
            </>
          ) : undefined
        }
      />
      {data.failed ? <Alert tone="danger">{t("failed")}</Alert> : null}
      {data.off ? (
        <Alert tone="info" live={false}>
          {t("off")}{" "}
          {can(ws, "hr.view") ? (
            <Link
              href={`/app/${ws.organisation.slug}/staff/hr-setup#hiring`}
              className="font-semibold underline underline-offset-4"
            >
              {t("offLink")}
            </Link>
          ) : (
            t("offAsk")
          )}
        </Alert>
      ) : null}
      {f ? (
        <Card className="py-0">
          <StatTileRow>
            <StatTile
              icon={ClipboardList}
              label={t("figures.open")}
              value={f.open}
              footnote={f.waiting ? t("figures.waiting", { count: f.waiting }) : undefined}
            />
            <StatTile
              icon={Users}
              label={t("figures.applicants")}
              value={f.applicants}
              footnote={t("figures.applicantsNote")}
            />
            <StatTile
              icon={CalendarDays}
              label={t("figures.interviews")}
              value={f.interviews}
              footnote={f.interviewDays.length ? days(f.interviewDays) : t("figures.sevenDays")}
            />
            <StatTile
              icon={MailQuestion}
              label={t("figures.offers")}
              value={f.offers}
              footnote={
                f.offerDays.length ? t("figures.made", { dates: days(f.offerDays) }) : undefined
              }
            />
          </StatTileRow>
        </Card>
      ) : null}
      <LinkTabs
        stay
        label={t("tabs.label")}
        tabs={tabs.map((k) => ({
          href: `${base}${PATHS[k]}`,
          label: t(`tabs.${k}`),
          active: k === tab,
        }))}
      />
      {children}
    </div>
  );
}
