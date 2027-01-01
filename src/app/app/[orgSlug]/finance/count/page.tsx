import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { ChangeHere } from "@/components/site/change-here";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { TintBox } from "@/components/ui/tint-box";
import { can, getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { addDays, formatDate, isoToLondonLocal } from "@/core/time";
import { formatPence } from "@/core/money";
import { loadMyTills } from "@/modules/finance/close-load";
import { TillCountForm, WaitingCounts } from "@/modules/finance/components/till-count-form";
import { MonthBar } from "@/modules/finance/components/month-bar";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.close.count");
  return { title: t("title") };
}

/**
 * Counting a till, on a phone at the end of a shift. No two-step sign-in and no sales: the person sees their own count, and
 * for the other tills only whether they were counted.
 */
export default async function CountPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/count">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "finance");
  requirePermission(ws, "finance.count_till");
  const t = await getTranslations("finance.close.count");
  const { today, day, properties } = await loadMyTills(ws, sp.day);
  const base = `/app/${ws.organisation.slug}/finance/count`;
  const at = (d: string) => (d === today ? base : `${base}?day=${d}`);
  const place = properties.find((p) => p.tills.some((x) => x.id === sp.till));
  const till = place?.closed ? undefined : place?.tills.find((x) => x.id === sp.till);

  if (till && place)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          title={t("countTitle", { till: till.name })}
          description={t("where", { property: place.name, day: formatDate(day) })}
        />
        <WaitingCounts userId={ws.user.id} back={at(day)} />
        <TillCountForm
          key={`${till.id}-${day}`}
          orgSlug={ws.organisation.slug}
          userId={ws.user.id}
          day={day}
          till={till}
          back={at(day)}
        />
      </div>
    );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("description")} />
      <FinanceTabs ws={ws} />
      <WaitingCounts userId={ws.user.id} />
      <MonthBar
        title={formatDate(day)}
        steps={{
          previous: { href: at(addDays(day, -1)), label: t("previousDay") },
          next: day < today ? { href: at(addDays(day, 1)), label: t("nextDay") } : null,
        }}
      />
      {properties.length ? null : can(ws, "finance.manage") ? (
        <EmptyState
          title={t("none1")}
          body={t("none2You")}
          action={
            <Button asChild>
              <Link href={`/app/${ws.organisation.slug}/finance/setup/daily-close`}>
                {t("openSettings")}
              </Link>
            </Button>
          }
        />
      ) : (
        <EmptyState title={t("none1")} body={t("none2")} />
      )}
      {properties.map((p) => (
        <TintBox key={p.id} heading="h2" tone="mauve" title={p.name}>
          {p.closed ? (
            <div className="border-border border-t p-5">
              {can(ws, "finance.manage") && can(ws, "finance.view") ? (
                <ChangeHere
                  link={t("openDay")}
                  href={`/app/${ws.organisation.slug}/finance/daily-close/${p.id}/${day}`}
                >
                  {t("closedYou")}
                </ChangeHere>
              ) : (
                <Alert tone="info">{t("closed")}</Alert>
              )}
            </div>
          ) : null}
          <ul className="divide-border border-border divide-y border-t">
            {p.tills.map((x) => {
              const words = (
                <>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-semibold break-words">{x.name}</span>
                    <span className="text-muted-foreground text-sm">
                      {x.mine
                        ? t("mine", {
                            amount: formatPence(x.mine.counted_pence),
                            time: isoToLondonLocal(x.mine.handed_in_at).slice(11, 16),
                          })
                        : x.counted
                          ? t("byOther")
                          : t("notYet")}
                    </span>
                  </span>
                  {p.closed ? null : (
                    <span className="text-accent-text shrink-0 font-bold">
                      {t(x.counted ? "again" : "count")}
                    </span>
                  )}
                </>
              );
              const look = "flex min-h-16 items-center gap-3 px-5 py-2";
              return (
                <li key={x.id}>
                  {p.closed ? (
                    <div className={look}>{words}</div>
                  ) : (
                    <Link
                      className={`hover:bg-surface-muted focus-visible:outline-offset-[-3px] ${look}`}
                      href={`${base}?${new URLSearchParams({ ...(day === today ? {} : { day }), till: x.id })}`}
                    >
                      {words}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </TintBox>
      ))}
    </div>
  );
}
