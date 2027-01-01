import type { Metadata } from "next";
import { noLeaveDates } from "@/core/no-leave-dates";
import { getCurrentProperty } from "@/core/properties";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ShowMoreRows } from "@/components/ui/show-more";
import { TintBox } from "@/components/ui/tint-box";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { loadMyRequests } from "@/modules/rota/requests/data";
import { groupMyRequests } from "@/modules/rota/requests/logic";
import { LeaveRequestForm } from "@/modules/rota/requests/components/leave-request-form";
import { UnavailabilityForm } from "@/modules/rota/requests/components/unavailability-form";
import { MyRequestRow } from "@/modules/rota/requests/components/my-request-row";
import { HolidayBalanceView } from "@/modules/rota/components/holiday-balance";
import { SickCard } from "@/modules/rota/components/sick-card";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("requests");
  return { title: t("title") };
}

const SECTIONS = ["answer", "waiting", "approved", "declined", "withdrawn"] as const;

/** The person's holiday, leave and unavailability requests: ask, answer, withdraw, history. */
export default async function MyRequestsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/requests">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "rota");
  const [t, tc] = await Promise.all([getTranslations("requests"), getTranslations("common")]);
  const slug = ws.organisation.slug;
  const [data, { properties }] = await Promise.all([loadMyRequests(ws), getCurrentProperty(ws)]);
  const closedDates = noLeaveDates(data.blackouts, properties);
  const groups = groupMyRequests(data.requests, data.today);
  const open = typeof sp.new === "string" ? sp.new : null;
  const defaultTypeId =
    (data.requestable.find((k) => k.system_key === "holiday") ?? data.requestable[0])?.id ?? "";
  const base = `/app/${slug}/requests`;
  const row = (r: (typeof data.requests)[number]) => (
    <MyRequestRow
      key={r.id}
      r={r}
      orgSlug={slug}
      today={data.today}
      names={data.names}
      leaveYear={data.balance?.hasBalance ? data.balance : null}
      me={ws.membershipId}
    />
  );
  const cancel = (
    <Button asChild variant="secondary" className="self-start">
      <Link href={base}>{tc("cancel")}</Link>
    </Button>
  );

  return (
    <div className="flex w-full flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        back={{ href: `/app/${slug}/rota/me`, label: t("backToMyShifts") }}
        actions={
          <>
            {open === "unavailability" ? null : (
              <Button asChild variant="secondary">
                <Link href={`${base}?new=unavailability#unavailability`}>
                  {t("newUnavailability")}
                </Link>
              </Button>
            )}
            {open === "leave" ? null : (
              <Button asChild>
                <Link href={`${base}?new=leave#leave`}>{t("newLeave")}</Link>
              </Button>
            )}
          </>
        }
      />

      {/* Opened by the buttons above, by My shifts and by "New" in the header. */}
      {open === "leave" ? (
        <TintBox
          id="leave"
          heading="h2"
          title={t("newLeave")}
          tone="mauve"
          className="scroll-mt-24"
        >
          <div className="border-border flex max-w-3xl flex-col gap-4 border-t px-5 pt-4 pb-5">
            {data.blackouts.length ? (
              <Alert tone="warning" title={t("blackouts.title")}>
                <p className="text-muted-foreground text-xs">{t("blackouts.hint")}</p>
                <ul className="mt-2 flex flex-col gap-1">
                  {closedDates.map((x) => (
                    <li key={x.key}>
                      {[
                        x.name,
                        x.from === x.to
                          ? formatDate(x.from)
                          : `${formatDate(x.from)} – ${formatDate(x.to)}`,
                        x.at.join(", "),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </li>
                  ))}
                </ul>
              </Alert>
            ) : null}
            <LeaveRequestForm
              orgSlug={slug}
              today={data.today}
              closeHref={base}
              typesHref={
                can(ws, "rota.manage") && can(ws, "locations.access_all")
                  ? `/app/${slug}/rota/leave`
                  : undefined
              }
              leaveYear={
                data.balance?.hasBalance ? { from: data.balance.from, to: data.balance.to } : null
              }
              defaultTypeId={defaultTypeId}
              types={data.requestable.map((k) => ({
                id: k.id,
                name: k.name,
                needsApproval: k.needs_approval,
                usesAllowance: k.uses_allowance,
                reasonRequired: k.reason_required,
                reasonPrompt: k.reason_prompt,
                notPaid: k.pay_type === "unpaid",
              }))}
            />
            {cancel}
          </div>
        </TintBox>
      ) : null}
      {open === "unavailability" ? (
        <TintBox
          id="unavailability"
          heading="h2"
          title={t("newUnavailability")}
          tone="mauve"
          className="scroll-mt-24"
        >
          <div className="border-border flex max-w-3xl flex-col gap-4 border-t px-5 pt-4 pb-5">
            <UnavailabilityForm
              orgSlug={slug}
              today={data.today}
              needsApproval={data.availabilityNeedsApproval}
              closeHref={base}
            />
            {cancel}
          </div>
        </TintBox>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <TintBox heading="h2" title={t("yours")} count={data.requests.length} tone="peach">
          {data.requests.length === 0 ? (
            <div className="border-border border-t">
              <EmptyState title={t("empty")} body={t("emptyBody")} />
            </div>
          ) : null}
          {SECTIONS.map((key) =>
            groups[key].length ? (
              <section
                key={key}
                aria-labelledby={`${key}-title`}
                className="border-border scroll-mt-24 border-t"
              >
                <div className="px-5 pt-4 pb-1">
                  <h3 id={`${key}-title`} className="font-bold">
                    {t(`sections.${key}`)}{" "}
                    <span className="text-muted-foreground font-semibold tabular-nums">
                      {groups[key].length}
                    </span>
                  </h3>
                  <p className="text-muted-foreground text-sm">{t(`sections.${key}Hint`)}</p>
                </div>
                <ShowMoreRows as="ul" className="divide-border divide-y">
                  {groups[key].map(row)}
                </ShowMoreRows>
              </section>
            ) : null,
          )}
          {groups.history.length ? (
            <details className="border-border border-t">
              <summary className="text-accent-text flex min-h-12 cursor-pointer items-center px-5 font-semibold hover:underline">
                {t("sections.history", { n: groups.history.length })}
              </summary>
              <ShowMoreRows as="ul" className="divide-border divide-y">
                {groups.history.map(row)}
              </ShowMoreRows>
            </details>
          ) : null}
        </TintBox>

        <div className="flex flex-col gap-6">
          <TintBox heading="h2" title={t("balance.title")} tone="cream">
            <div className="border-border border-t px-5 py-3">
              <HolidayBalanceView balance={data.balance} idPrefix="my-balance" />
            </div>
          </TintBox>
          {data.sickTypeActive ? (
            <SickCard orgSlug={slug} today={data.today} open={data.openSick} />
          ) : null}
        </div>
      </div>
    </div>
  );
}
