import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { WorkforceTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Select } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import {
  groupByDates,
  LEAVING_REASONS,
  type LeavingReason,
  type MemberDates,
} from "@/core/leaving";
import { MemberDatesForm } from "../../settings/_parts/member-dates-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("staff.leaving");
  return { title: t("title") };
}

/**
 * Who joined, who is leaving and who left, with the same dates form as Settings, People. The
 * database lists only the people whose dates the reader may set, and their reasons with them.
 */
export default async function JoinersLeaversPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/staff/joiners-leavers">) {
  const { orgSlug } = await params;
  const { person: personId } = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  if (!can(ws, "people.manage")) notFound();
  const t = await getTranslations("staff.leaving");
  const tr = await getTranslations("settings.people.leavingReasons");
  const tc = await getTranslations("common");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/staff/joiners-leavers`;
  const supabase = await createClient();
  const { data, error } = await fetchAll<MemberDates>((a, b) =>
    supabase
      .rpc("member_dates_list", { p_org: ws.organisation.id })
      .order("membership_id")
      .range(a, b),
  );
  const header = (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <WorkforceTabs ws={ws} />
    </>
  );
  if (error) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Alert tone="danger">{t("failed")}</Alert>
      </div>
    );
  }
  const people = (data ?? []).sort((a, b) => a.full_name.localeCompare(b.full_name, "en-GB"));
  const today = londonToday();
  const { joined, leaving, left } = groupByDates(people, today);
  const gone = new Set(left);
  const chosen = typeof personId === "string" ? personId : null;
  const open = people.find((p) => p.membership_id === chosen);
  const reasonOf = (p: MemberDates) => {
    const reason = LEAVING_REASONS.find((r) => r === p.reason) as LeavingReason | undefined;
    return !reason || reason === "not_recorded"
      ? t("reasonMissing")
      : t("reason", { reason: tr(reason) });
  };
  const row = (p: MemberDates, meta: string) => (
    <ListRow
      key={p.membership_id}
      href={`${base}?person=${p.membership_id}#dates`}
      title={p.full_name}
      meta={meta}
      fullTitle
      word={tc("editRow")}
    />
  );

  return (
    <div className="flex flex-col gap-6">
      {header}

      {open ? (
        <TintBox
          id="dates"
          className="scroll-mt-24"
          heading="h2"
          tone="peach"
          title={t("datesFor", { name: open.full_name })}
          action={
            <Button asChild variant="ghost" size="md">
              <Link href={base}>{t("close")}</Link>
            </Button>
          }
        >
          <BoxBody>
            <MemberDatesForm
              key={open.membership_id}
              orgSlug={slug}
              person={open}
              left={gone.has(open)}
            />
            <Link
              href={`/app/${slug}/settings/people/${open.membership_id}?tab=leaving`}
              className="text-accent-text self-start font-semibold underline underline-offset-4"
            >
              {t("settings")}
            </Link>
          </BoxBody>
        </TintBox>
      ) : (
        <>
          {chosen ? <Alert tone="info">{t("notInReach")}</Alert> : null}
          {people.length ? (
            <form method="get" action={base} className="flex flex-wrap items-end gap-3">
              <div className="min-w-0 flex-1 basis-60 sm:max-w-sm">
                <Field id="jl-person" label={t("choose")}>
                  <Select name="person" required defaultValue="">
                    <option value="">{t("choosePlaceholder")}</option>
                    {people.map((p) => (
                      <option key={p.membership_id} value={p.membership_id}>
                        {p.full_name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Button type="submit" variant="secondary">
                {t("open")}
              </Button>
            </form>
          ) : null}
        </>
      )}

      <ListRows title={t("leaving")} count={leaving.length} tone="peach">
        {leaving.length ? (
          leaving.map((p) =>
            row(p, `${t("lastDay", { date: formatDate(p.ends_on!) })} · ${reasonOf(p)}`),
          )
        ) : (
          <EmptyState title={t("noneLeaving")} />
        )}
      </ListRows>
      <ListRows title={t("joined")} count={joined.length} tone="mauve">
        {joined.length ? (
          joined.map((p) =>
            row(
              p,
              t(p.starts_on! > today ? "startsOn" : "startedOn", {
                date: formatDate(p.starts_on!),
              }),
            ),
          )
        ) : (
          <EmptyState title={t("noneJoined")} />
        )}
      </ListRows>
      <ListRows title={t("left")} count={left.length} tone="cream">
        {left.length ? (
          left.map((p) =>
            row(p, `${t("lastDay", { date: formatDate(p.ends_on!) })} · ${reasonOf(p)}`),
          )
        ) : (
          <EmptyState title={t("noneLeft")} />
        )}
      </ListRows>
      <p className="text-muted-foreground text-sm">{t("scope")}</p>
    </div>
  );
}
