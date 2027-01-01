import type { Metadata } from "next";
import { joinWords } from "@/lib/join-words";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { PageHeader } from "@/components/app-shell/page-header";
import { EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { londonToday } from "@/core/time";
import { WorkforceTabs } from "@/components/app-shell/section-tabs";
import { PeopleSearchForm } from "@/components/people/people-search-form";
import { listTeam } from "@/core/people";
import { byName, matchesSearch, searchWords } from "@/core/people-search";
import { getCurrentProperty } from "@/core/properties";
import {
  certificateStatus,
  currentCertificates,
  type CertificateStatus,
} from "@/modules/staff/certificates";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("staff");
  return { title: t("title") };
}

const RANK: Record<CertificateStatus, number> = { expired: 0, expiring: 1, valid: 2, no_expiry: 3 };

export default async function StaffPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/staff">) {
  const { orgSlug } = await params;
  const q = searchWords((await searchParams).q);
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  const base = `/app/${ws.organisation.slug}/staff`;
  if (!can(ws, "staff.view")) redirect(`${base}/${ws.membershipId}`);
  const t = await getTranslations("staff");
  const ts = await getTranslations("peopleSearch");
  const people = `/app/${ws.organisation.slug}/settings/people`;

  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);
  const [teamAll, { data: profiles }, { data: steps }, { data: progress }, { data: certs }] =
    await Promise.all([
      listTeam(ws),
      loaded(
        fetchAll((from, to) =>
          supabase
            .from("staff_profiles")
            .select("membership_id, job_title")
            .eq("organisation_id", ws.organisation.id)
            .order("membership_id")
            .range(from, to),
        ),
      ),
      loaded(
        supabase
          .from("onboarding_steps")
          .select("id")
          .eq("organisation_id", ws.organisation.id)
          .is("archived_at", null),
      ),
      loaded(
        fetchAll((from, to) =>
          supabase
            .from("onboarding_progress")
            .select("membership_id, step_id")
            .eq("organisation_id", ws.organisation.id)
            .order("membership_id")
            .order("id")
            .range(from, to),
        ),
      ),
      loaded(
        fetchAll((from, to) =>
          supabase
            .from("certificates")
            .select("membership_id, name, expires_on")
            .eq("organisation_id", ws.organisation.id)
            .order("membership_id")
            .order("id")
            .range(from, to),
        ),
      ),
    ]);

  const today = londonToday();
  // People working at the selected property, plus those not tied to one (e.g. owners).
  const team = teamAll.filter(
    (m) =>
      m.inReach && (!current || m.locationIds.length === 0 || m.locationIds.includes(current.id)),
  );
  const jobTitle = new Map((profiles ?? []).map((p) => [p.membership_id, p.job_title]));
  const shown = team
    .filter((m) => matchesSearch(q, [m.name, jobTitle.get(m.membershipId), m.roleName]))
    .sort(byName);
  const stepIds = new Set((steps ?? []).map((s) => s.id));
  const worstCert = (membershipId: string) =>
    currentCertificates((certs ?? []).filter((c) => c.membership_id === membershipId))
      .map((c) => certificateStatus(c.expires_on, today))
      .sort((a, b) => RANK[a] - RANK[b])[0] ?? null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={
          <>
            {t("description")}{" "}
            {can(ws, "people.view")
              ? t.rich("peopleLink", {
                  people: (words) => (
                    <Link
                      href={people}
                      className="text-accent-text font-semibold underline underline-offset-4"
                    >
                      {words}
                    </Link>
                  ),
                })
              : null}
          </>
        }
        actions={
          can(ws, "people.view") && can(ws, "people.manage") ? (
            <Button asChild>
              <Link href={`${people}?new=person#new-person`}>{t("invite")}</Link>
            </Button>
          ) : undefined
        }
      />
      <WorkforceTabs ws={ws} />
      <PeopleSearchForm action={base} q={q} />
      <ListRows title={t("tabs.team")} count={shown.length}>
        {shown.length === 0 ? (
          <EmptyState
            title={
              !q
                ? t("emptyTeam")
                : current
                  ? ts("noneHere", { q, property: current.name })
                  : ts("none", { q })
            }
            action={
              q && can(ws, "people.view") ? (
                <Button asChild variant="secondary">
                  <Link href={`${people}?q=${encodeURIComponent(q)}`}>{ts("searchPeople")}</Link>
                </Button>
              ) : undefined
            }
          />
        ) : null}
        {shown.map((m) => {
          const done = (progress ?? []).filter(
            (p) => p.membership_id === m.membershipId && stepIds.has(p.step_id),
          ).length;
          const cert = worstCert(m.membershipId);
          return (
            <ListRow
              key={m.membershipId}
              href={`${base}/${m.membershipId}`}
              title={m.name}
              fullTitle
              phoneFit
              meta={joinWords([
                jobTitle.get(m.membershipId),
                m.roleName,
                stepIds.size > 0 ? t("onboardingProgress", { done, total: stepIds.size }) : null,
              ])}
              status={
                cert === "expired" || cert === "expiring"
                  ? {
                      label: t(`certificates.status.${cert}`),
                      tone: cert === "expired" ? "danger" : "warning",
                    }
                  : undefined
              }
            />
          );
        })}
      </ListRows>
    </div>
  );
}
