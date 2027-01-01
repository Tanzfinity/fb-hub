import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProperty } from "@/core/properties";
import { can, type Workspace } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { CertificateBadge } from "@/modules/staff/components/certificate-badge";
import { certificateStatus } from "@/modules/staff/certificates";
import { assignmentLines, sortQualifications } from "./record";

const QUALIFICATION_TONE = {
  valid: "success",
  expiring: "warning",
  expired: "danger",
  missing: "danger",
} as const;

/**
 * The person's own record without needing staff.view: name, contact, role, job positions,
 * where they work, their employment dates and, with the Staff module on, their qualifications
 * and certificates. Every read is about the person themselves and runs under their own RLS
 * (members read their own membership, assignments and, with Staff on, their own profile and
 * certificates). HR and pay data are deliberately left out: they stay on the staff record
 * page behind the hr_* functions and a two-step sign-in, which this card links to.
 */
export async function MyRecord({ ws }: { ws: Workspace }) {
  const t = await getTranslations("me.myRecord");
  const tq = await getTranslations("competency.status");
  const supabase = await createClient();
  const staffOn = ws.enabledModules.has("staff");
  const [{ properties }, membership, assignments, profile, certs, required] = await Promise.all([
    getCurrentProperty(ws),
    supabase
      .from("memberships")
      .select("starts_on, ends_on")
      .eq("id", ws.membershipId)
      .maybeSingle(),
    supabase
      .from("employee_assignments")
      .select("id, location_id, department_id, job_title, job_position_id, is_primary")
      .eq("organisation_id", ws.organisation.id)
      .eq("membership_id", ws.membershipId)
      .order("id")
      .limit(200),
    staffOn
      ? supabase
          .from("staff_profiles")
          .select("phone, employment_type")
          .eq("membership_id", ws.membershipId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    staffOn
      ? supabase
          .from("certificates")
          .select("id, name, issuer, expires_on")
          .eq("organisation_id", ws.organisation.id)
          .eq("membership_id", ws.membershipId)
          .order("expires_on", { ascending: true, nullsFirst: false })
          .order("id")
          .limit(200)
      : Promise.resolve({ data: [] as never[], error: null }),
    staffOn
      ? supabase
          .rpc("competency_compliance_items", { p_org: ws.organisation.id })
          .eq("membership_id", ws.membershipId)
          .order("qualification_name")
      : Promise.resolve({ data: [] as never[], error: null }),
  ]);

  const deptIds = [
    ...new Set((assignments.data ?? []).map((a) => a.department_id).filter(Boolean)),
  ] as string[];
  const { data: depts, error: deptError } = deptIds.length
    ? await supabase.from("departments").select("id, name").in("id", deptIds)
    : { data: [] as { id: string; name: string }[], error: null };

  const failed =
    [membership, assignments, profile, certs, required].some((r) => r.error) || deptError;
  const lines = assignmentLines(assignments.data ?? [], {
    places: new Map(properties.map((p) => [p.id, p.name])),
    departments: new Map((depts ?? []).map((d) => [d.id, d.name])),
    positions: new Map(ws.jobPositions.map((p) => [p.id, p.name])),
  });
  const today = londonToday();
  const ts = await getTranslations("staff");
  const facts: [string, string | null, boolean?][] = [
    [t("email"), ws.user.email ?? null],
    [t("phone"), profile.data?.phone ?? null],
    [t("role"), ws.role.name],
    [t("positions"), ws.jobPositions.map((p) => p.name).join(", ") || null],
    [
      t("employment"),
      profile.data?.employment_type
        ? ts(`employmentTypes.${profile.data.employment_type}` as never)
        : null,
    ],
    [t("started"), membership.data?.starts_on ? formatDate(membership.data.starts_on) : null],
    [t("lastDay"), membership.data?.ends_on ? formatDate(membership.data.ends_on) : null],
    // On a computer only: on a phone the card at the top has it.
    [t("canOpen"), properties.map((p) => p.name).join(", ") || null, true],
  ];

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription>
            {t(staffOn && can(ws, "staff.manage") ? "hintYou" : "hint")}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {failed ? <Alert tone="warning">{t("loadFailed")}</Alert> : null}
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            {facts
              .filter(([label, value]) => value || label !== t("lastDay"))
              .map(([label, value, wide]) => (
                <div key={label} className={wide ? "min-w-0 max-md:hidden" : "min-w-0"}>
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-medium break-words">{value || "—"}</dd>
                </div>
              ))}
          </dl>
          <div className="flex flex-col gap-2">
            <h3 className="font-bold">{t("whereIWork")}</h3>
            {lines.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t("noAssignments")}</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {lines.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-semibold">{l.place || t("unknownPlace")}</span>
                    <span className="text-muted-foreground">
                      {l.department === null
                        ? t("wholeProperty")
                        : l.department || t("unknownDept")}
                    </span>
                    {l.position ? <span>· {l.position}</span> : null}
                    {l.primary ? <Badge tone="accent">{t("primary")}</Badge> : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {staffOn ? (
            <Link
              href={`/app/${ws.organisation.slug}/staff/${ws.membershipId}?tab=pay`}
              className="text-accent-text inline-flex min-h-11 items-center self-start text-sm font-semibold hover:underline"
            >
              {t("hrLink")}
            </Link>
          ) : null}
        </CardContent>
      </Card>

      {staffOn ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("qualificationsTitle")}</CardTitle>
            <CardDescription>{t("qualificationsHint")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            {(required.data ?? []).length ? (
              <div className="flex flex-col gap-2">
                <h3 className="font-bold">{t("required")}</h3>
                <ul className="flex flex-col gap-2 text-sm">
                  {sortQualifications(required.data ?? []).map((q) => (
                    <li key={q.qualification_type_id} className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1 font-medium">{q.qualification_name}</span>
                      {q.expires_on ? (
                        <span className="text-muted-foreground">
                          {t("expires", { date: formatDate(q.expires_on) })}
                        </span>
                      ) : null}
                      <Badge
                        tone={
                          QUALIFICATION_TONE[q.status as keyof typeof QUALIFICATION_TONE] ??
                          "neutral"
                        }
                      >
                        {tq(q.status as never)}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="flex flex-col gap-2">
              <h3 className="font-bold">{t("certificates")}</h3>
              {(certs.data ?? []).length === 0 ? (
                <p className="text-muted-foreground text-sm">{t("noCertificates")}</p>
              ) : (
                <ul className="flex flex-col gap-2 text-sm">
                  {(certs.data ?? []).map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{c.name}</span>
                        {c.issuer ? (
                          <span className="text-muted-foreground"> · {c.issuer}</span>
                        ) : null}
                      </span>
                      {c.expires_on ? (
                        <span className="text-muted-foreground">
                          {t("expires", { date: formatDate(c.expires_on) })}
                        </span>
                      ) : null}
                      <CertificateBadge status={certificateStatus(c.expires_on, today)} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
