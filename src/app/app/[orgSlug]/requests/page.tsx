import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import {
  CalendarClock,
  CalendarDays,
  CalendarX2,
  Clock,
  History,
  MessageCircleQuestion,
} from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { ListRows } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { loadMyRequests } from "@/modules/rota/requests/data";
import { groupMyRequests } from "@/modules/rota/requests/logic";
import { LeaveRequestForm } from "@/modules/rota/requests/components/leave-request-form";
import { UnavailabilityForm } from "@/modules/rota/requests/components/unavailability-form";
import { MyRequestRow } from "@/modules/rota/requests/components/my-request-row";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("requests");
  return { title: t("title") };
}

const SECTIONS = [
  ["answer", MessageCircleQuestion],
  ["waiting", Clock],
  ["approved", CalendarDays],
  ["declined", CalendarX2],
  ["withdrawn", History],
] as const;

/** The person's holiday, leave and unavailability requests: ask, answer, withdraw, history. */
export default async function MyRequestsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/requests">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "rota");
  const t = await getTranslations("requests");
  const slug = ws.organisation.slug;
  const data = await loadMyRequests(ws);
  const groups = groupMyRequests(data.requests, data.today);
  const open = typeof sp.new === "string" ? sp.new : null;
  const defaultTypeId =
    (data.requestable.find((k) => k.system_key === "holiday") ?? data.requestable[0])?.id ?? "";
  const b = data.balance;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        eyebrow={ws.organisation.name}
        title={t("title")}
        description={t("description")}
        back={{ href: `/app/${slug}/rota/me`, label: t("backToMyShifts") }}
      />

      <section aria-labelledby="balance-title" className="flex flex-col gap-2">
        <h2 id="balance-title" className="sr-only">
          {t("balance.title")}
        </h2>
        <dl className="grid grid-cols-3 gap-3 text-center">
          {(
            [
              ["left", b.left],
              ["booked", b.booked],
              ["pending", b.pending],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="bg-surface-muted rounded-md p-3">
              <dt className="text-muted-foreground text-xs">{t(`balance.${k}`)}</dt>
              <dd className="text-2xl font-bold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="text-muted-foreground text-xs">
          {t("balance.hint", {
            entitlement: b.entitlement,
            from: formatDate(b.from),
            to: formatDate(b.to),
          })}
        </p>
      </section>

      <div className="grid gap-4">
        <Card>
          <CardContent className="pt-(--card-pad)">
            <details id="leave" open={open === "leave"} className="group scroll-mt-24">
              <summary className="bg-accent text-accent-foreground flex min-h-12 cursor-pointer list-none items-center justify-center gap-2 rounded-(--radius-button) px-5 text-base font-bold hover:brightness-105 [&::-webkit-details-marker]:hidden">
                <CalendarDays className="size-5" aria-hidden />
                {t("newLeave")}
              </summary>
              <div className="mt-4 flex flex-col gap-4">
                {data.blackouts.length ? (
                  <Alert tone="warning" title={t("blackouts.title")}>
                    <p className="text-muted-foreground text-xs">{t("blackouts.hint")}</p>
                    <ul className="mt-2 flex flex-col gap-1">
                      {data.blackouts.map((x) => (
                        <li key={x.id}>
                          {x.name} ·{" "}
                          {x.starts_on === x.ends_on
                            ? formatDate(x.starts_on)
                            : `${formatDate(x.starts_on)} – ${formatDate(x.ends_on)}`}
                        </li>
                      ))}
                    </ul>
                  </Alert>
                ) : null}
                <LeaveRequestForm
                  orgSlug={slug}
                  today={data.today}
                  defaultTypeId={defaultTypeId}
                  types={data.requestable.map((k) => ({
                    id: k.id,
                    name: k.name,
                    needsApproval: k.needs_approval,
                    usesAllowance: k.uses_allowance,
                    reasonRequired: k.reason_required,
                    reasonPrompt: k.reason_prompt,
                  }))}
                />
              </div>
            </details>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-(--card-pad)">
            <details id="unavailability" open={open === "unavailability"} className="scroll-mt-24">
              <summary className="border-foreground bg-surface text-foreground hover:bg-surface-muted flex min-h-12 cursor-pointer list-none items-center justify-center gap-2 rounded-(--radius-button) border px-5 text-base font-bold [&::-webkit-details-marker]:hidden">
                <CalendarClock className="size-5" aria-hidden />
                {t("newUnavailability")}
              </summary>
              <div className="mt-4">
                <UnavailabilityForm
                  orgSlug={slug}
                  today={data.today}
                  needsApproval={data.availabilityNeedsApproval}
                />
              </div>
            </details>
          </CardContent>
        </Card>
      </div>

      {data.requests.length === 0 ? (
        <EmptyState icon={CalendarDays} title={t("empty")} body={t("emptyBody")} />
      ) : null}

      {SECTIONS.map(([key, icon]) =>
        groups[key].length ? (
          <section
            key={key}
            aria-labelledby={`${key}-title`}
            className="flex scroll-mt-24 flex-col gap-3"
          >
            <SectionHeading
              id={`${key}-title`}
              icon={icon}
              title={t(`sections.${key}`)}
              count={groups[key].length}
              description={t(`sections.${key}Hint`)}
            />
            <ListRows>
              {groups[key].map((r) => (
                <MyRequestRow
                  key={r.id}
                  r={r}
                  orgSlug={slug}
                  today={data.today}
                  names={data.names}
                  me={ws.membershipId}
                />
              ))}
            </ListRows>
          </section>
        ) : null,
      )}

      {groups.history.length ? (
        <details className="flex flex-col gap-3">
          <summary className="text-accent-text inline-flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
            <History className="size-4" aria-hidden />
            {t("sections.history", { n: groups.history.length })}
          </summary>
          <ListRows className="mt-3">
            {groups.history.map((r) => (
              <MyRequestRow
                key={r.id}
                r={r}
                orgSlug={slug}
                today={data.today}
                names={data.names}
                me={ws.membershipId}
              />
            ))}
          </ListRows>
        </details>
      ) : null}
    </div>
  );
}
