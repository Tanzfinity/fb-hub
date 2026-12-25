import type { Metadata } from "next";
import { OtherPropertyLine } from "@/components/other-property-line";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { ListRows } from "@/components/ui/list-row";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ActionRow, BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import Link from "@/components/ui/link";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatTime, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { WaitlistForm, WaitlistStatusButtons } from "@/modules/spa/components/booking-forms";
import { loadPackages, loadSetupLists, loadWaitlist } from "@/modules/spa/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("spa.waitlist");
  return { title: t("title") };
}

/**
 * The spa waitlist: guests waiting for a day, from today on. Staff contact them by hand;
 * nothing is sent. Contact details show to people who can book only.
 */
export default async function SpaWaitlistPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/spa/waitlist">) {
  const [{ orgSlug }, sp] = await Promise.all([params, searchParams]);
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "spa");
  const t = await getTranslations("spa.waitlist");
  const ts = await getTranslations("spa");
  const tc = await getTranslations("common");
  const base = `/app/${ws.organisation.slug}/spa`;
  const today = londonToday();
  const all = sp.show === "all";

  const { current } = await getCurrentProperty(ws);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} />
        <EmptyState title={ts("noProperty")} />
      </div>
    );
  }
  const supabase = await createClient();
  const canBook = can(ws, "spa.book");
  const [list, setup, pkgs] = await Promise.all([
    loadWaitlist(ws, supabase, current.id, today, all, canBook),
    loadSetupLists(ws, supabase, current.id),
    loadPackages(ws, supabase, current.id),
  ]);
  const treatmentName = new Map(setup.treatments.map((tr) => [tr.id, tr.name]));
  const packageName = new Map(pkgs.packages.map((p) => [p.id, p.name]));
  const here = `${base}/waitlist${all ? "?show=all" : ""}`;
  const adding = canBook && sp.new === "1";
  const failed = list.failed || setup.failed || pkgs.failed;
  const window = (e: (typeof list.entries)[number]) =>
    e.earliest && e.latest
      ? t("between", { from: formatTime(e.earliest), to: formatTime(e.latest) })
      : e.earliest
        ? t("after", { time: formatTime(e.earliest) })
        : e.latest
          ? t("before", { time: formatTime(e.latest) })
          : t("anyTime");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          canBook && !adding ? (
            <Button asChild>
              <Link href={`${here}${all ? "&" : "?"}new=1`}>{t("addTitle")}</Link>
            </Button>
          ) : undefined
        }
      />
      <SpaTabs ws={ws} />
      {!setup.failed && setup.treatments.length === 0 ? (
        <OtherPropertyLine ws={ws} what="treatments" />
      ) : null}

      {adding ? (
        <TintBox heading="h2" tone="mauve" title={t("addTitle")} description={t("addBody")}>
          <BoxBody>
            <WaitlistForm
              orgSlug={ws.organisation.slug}
              locationId={current.id}
              date={today}
              treatments={setup.treatments.filter((tr) => !tr.archived_at)}
              packages={pkgs.packages}
            />
            <Button asChild variant="secondary" className="self-start">
              <Link href={here}>{tc("cancel")}</Link>
            </Button>
          </BoxBody>
        </TintBox>
      ) : null}

      <LinkTabs
        label={t("title")}
        tabs={[
          { href: `${base}/waitlist`, label: t("listOpen"), active: !all },
          { href: `${base}/waitlist?show=all`, label: t("listAll"), active: all },
        ]}
      />
      {failed ? (
        <Alert tone="danger">{ts("loadFailed")}</Alert>
      ) : (
        <ListRows title={all ? t("listAll") : t("listOpen")} count={list.entries.length}>
          {list.entries.length ? (
            list.entries.map((e) => (
              <ActionRow
                key={e.id}
                title={`${formatDate(e.on_date)} · ${e.guest_name}`}
                meta={
                  <>
                    <p>
                      {[
                        e.treatment_id
                          ? treatmentName.get(e.treatment_id)
                          : e.package_id
                            ? packageName.get(e.package_id)
                            : t("anything"),
                        window(e),
                        list.contacts.get(e.id)?.guest_phone,
                        list.contacts.get(e.id)?.guest_email,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {list.contacts.get(e.id)?.notes ? (
                      <p>{list.contacts.get(e.id)?.notes}</p>
                    ) : null}
                  </>
                }
                word={t(`statuses.${e.status}`)}
              >
                {canBook ? (
                  <WaitlistStatusButtons
                    orgSlug={ws.organisation.slug}
                    entry={e}
                    name={e.guest_name}
                  />
                ) : null}
              </ActionRow>
            ))
          ) : (
            <EmptyState title={t("emptyTitle")} body={t("emptyBody")} />
          )}
        </ListRows>
      )}
    </div>
  );
}
