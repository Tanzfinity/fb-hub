import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ChevronRight, Users } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatLongDate, londonToday } from "@/core/time";
import { WorkforceTabs } from "@/components/app-shell/section-tabs";
import { CertificateBadge } from "@/modules/staff/components/certificate-badge";
import { listTeam } from "@/core/people";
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

export default async function StaffPage({ params }: PageProps<"/app/[orgSlug]/staff">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  const base = `/app/${ws.organisation.slug}/staff`;
  if (!can(ws, "staff.view")) redirect(`${base}/${ws.membershipId}`);
  const t = await getTranslations("staff");

  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);
  const [teamAll, { data: profiles }, { data: steps }, { data: progress }, { data: certs }] =
    await Promise.all([
      listTeam(ws),
      supabase
        .from("staff_profiles")
        .select("membership_id, job_title")
        .eq("organisation_id", ws.organisation.id),
      supabase
        .from("onboarding_steps")
        .select("id")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null),
      fetchAll((from, to) =>
        supabase
          .from("onboarding_progress")
          .select("membership_id, step_id")
          .eq("organisation_id", ws.organisation.id)
          .order("membership_id")
          .order("id")
          .range(from, to),
      ),
      fetchAll((from, to) =>
        supabase
          .from("certificates")
          .select("membership_id, name, expires_on")
          .eq("organisation_id", ws.organisation.id)
          .order("membership_id")
          .order("id")
          .range(from, to),
      ),
    ]);

  const today = londonToday();
  // People working at the selected property, plus those not tied to one (e.g. owners).
  const team = teamAll.filter(
    (m) =>
      m.inReach && (!current || m.locationIds.length === 0 || m.locationIds.includes(current.id)),
  );
  const stepIds = new Set((steps ?? []).map((s) => s.id));
  const jobTitle = new Map((profiles ?? []).map((p) => [p.membership_id, p.job_title]));
  const worstCert = (membershipId: string) =>
    currentCertificates((certs ?? []).filter((c) => c.membership_id === membershipId))
      .map((c) => certificateStatus(c.expires_on, today))
      .sort((a, b) => RANK[a] - RANK[b])[0] ?? null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={formatLongDate(new Date())}
        title={t("title")}
        description={t("description")}
      />
      <WorkforceTabs ws={ws} />
      <Card>
        <CardContent className="pt-6">
          {team.length === 0 ? (
            <EmptyState icon={Users} title={t("emptyTeam")} />
          ) : (
            <ul className="divide-border flex flex-col divide-y">
              {team.map((m) => {
                const done = (progress ?? []).filter(
                  (p) => p.membership_id === m.membershipId && stepIds.has(p.step_id),
                ).length;
                const cert = worstCert(m.membershipId);
                return (
                  <li key={m.membershipId}>
                    <Link
                      href={`${base}/${m.membershipId}`}
                      className="hover:bg-surface-muted -mx-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md px-3 py-3"
                    >
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-semibold">{m.name}</span>
                        <span className="text-muted-foreground truncate text-sm">
                          {[jobTitle.get(m.membershipId), m.roleName].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      {stepIds.size > 0 ? (
                        <Badge tone={done === stepIds.size ? "success" : "info"}>
                          {t("onboardingProgress", { done, total: stepIds.size })}
                        </Badge>
                      ) : null}
                      {cert && cert !== "no_expiry" && cert !== "valid" ? (
                        <CertificateBadge status={cert} />
                      ) : null}
                      <ChevronRight className="text-muted-foreground size-4" aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
