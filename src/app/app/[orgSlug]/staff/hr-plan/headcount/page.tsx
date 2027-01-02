import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { DateSteps } from "@/components/ui/date-steps";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { formatMonth } from "@/modules/finance/months";
import { getHrWorkspace } from "@/modules/hr/access";
import { HeadcountCost, HeadcountList, PlanPosition } from "@/modules/hr/components/headcount";
import { PlanHeader } from "@/modules/hr/components/plan-header";
import { monthOn, type Headcount } from "@/modules/hr/headcount";
import { isoToLondonLocal } from "@/core/time";
import { twoStepOk } from "@/core/two-step";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.plan.titles");
  return { title: t("headcount") };
}

/** Places planned beside the people in post and the open vacancies, a whole year of the business at a time. */
export default async function HeadcountPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/staff/hr-plan/headcount">) {
  const { orgSlug } = await params;
  const { year } = await searchParams;
  const ws = await getHrWorkspace(orgSlug);
  const t = await getTranslations("hr.plan.headcount");
  const td = await getTranslations("common.dates");
  const slug = ws.organisation.slug;
  const path = `/app/${slug}/staff/hr-plan/headcount`;
  const header = <PlanHeader ws={ws} page="headcount" />;
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        {header}
        <MfaRequired next={path} />
      </div>
    );
  const supabase = await createClient();
  const { data } = await loaded(
    supabase.rpc("hr_headcount", {
      p_org: ws.organisation.id,
      p_year:
        typeof year === "string" && /^20\d{2}-(0[1-9]|1[0-2])-01$/.test(year) ? year : undefined,
    }),
  );
  const plan = data as unknown as Headcount;
  const since = isoToLondonLocal(ws.organisation.created_at).slice(0, 10);
  const [before, after] = [monthOn(plan.year, -12), monthOn(plan.year, 12)];
  return (
    <div className="flex flex-col gap-6">
      {header}
      <DateSteps
        as="h2"
        previous={
          // back to the year the business started here, and at least to last year
          plan.year > since || plan.year > monthOn(plan.today, -12)
            ? { href: `${path}?year=${before}`, label: t("yearBefore") }
            : null
        }
        next={
          after <= monthOn(plan.today, 24)
            ? { href: `${path}?year=${after}`, label: t("yearAfter") }
            : null
        }
        now={
          plan.year <= plan.today && plan.today < after
            ? null
            : { href: path, label: td("thisYear") }
        }
      >
        {t("year", {
          from: formatMonth(plan.year),
          to: formatMonth(monthOn(plan.year, 11)),
        })}
      </DateSteps>
      <HeadcountList slug={slug} plan={plan} />
      {plan.places.length ? <PlanPosition slug={slug} plan={plan} /> : null}
      <HeadcountCost slug={slug} plan={plan} />
    </div>
  );
}
