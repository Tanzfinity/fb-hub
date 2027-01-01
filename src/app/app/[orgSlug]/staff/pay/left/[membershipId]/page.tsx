import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { listFormerPeople, listTeam } from "@/core/people";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { londonToday } from "@/core/time";
import { HrPanel } from "@/modules/hr/components/hr-panel";
import { DATE_RE } from "@/modules/hr/payroll";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.payPage");
  return { title: t("title") };
}

/**
 * The pay of somebody who left or was deleted, reached from the payroll check that stops on their hours:
 * they have no staff page any more, and payroll can't go on without their rate. The same rules as their
 * page had: pay.manage with two-step sign-in, somebody of a property you look after, and it is logged.
 */
export default async function LeftPayPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/staff/pay/left/[membershipId]">) {
  const [{ orgSlug, membershipId }, sp] = await Promise.all([params, searchParams]);
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  requireModule(ws, "hr_pay");
  if (!can(ws, "pay.manage")) notFound();
  const t = await getTranslations("hr.payLeft");
  const pay = `/app/${ws.organisation.slug}/staff/pay`;
  const day = (v: unknown) => (typeof v === "string" && DATE_RE.test(v) ? v : null);
  const [from, to] = [day(sp.from), day(sp.to)];
  const missing = day(sp.day);
  const location = typeof sp.location === "string" ? sp.location : "";
  const period = from && to ? { from, to, location } : null;
  const back = period
    ? `${pay}?${new URLSearchParams({ run: "1", ...period })}`
    : `${pay}?view=payroll`;
  const query = new URLSearchParams({ ...(missing ? { day: missing } : {}), ...period });
  const path = `${pay}/left/${membershipId}${query.size ? `?${query}` : ""}`;

  if (!twoStepOk(ws)) return <MfaRequired next={path} />;

  const person = (await listFormerPeople(ws)).find((p) => p.membershipId === membershipId);
  if (!person) {
    // Back at work since the address was made: their own page.
    if ((await listTeam(ws)).some((m) => m.membershipId === membershipId))
      redirect(`/app/${ws.organisation.slug}/staff/${membershipId}?tab=pay`);
    notFound();
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: back, label: t("back") }}
        title={t("title", { name: person.name })}
        eyebrow={t("left")}
        description={t("hint")}
      />
      <HrPanel
        ws={ws}
        membershipId={membershipId}
        left={{ from: missing ?? londonToday(), path }}
      />
    </div>
  );
}
