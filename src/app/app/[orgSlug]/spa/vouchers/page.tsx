import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRows } from "@/components/ui/list-row";
import { ActionRow, BoxBody, OpenRow } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import {
  IssueVoucherForm,
  VoidVoucherForm,
  VoucherPriceForm,
} from "@/modules/spa/components/booking-forms";
import { VoucherLookup } from "@/modules/spa/components/voucher-lookup";
import { loadSetupLists, loadUnpriced, loadVouchers } from "@/modules/spa/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("spa.vouchers");
  return { title: t("title") };
}

/** Gift vouchers sold in person: look one up (spa.book), issue and void (spa.manage). */
export default async function SpaVouchersPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/spa/vouchers">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "spa");
  const t = await getTranslations("spa.vouchers");
  const ts = await getTranslations("spa");
  const tc = await getTranslations("common");
  const today = londonToday();
  const canManage = can(ws, "spa.manage");
  const canSee = canManage || can(ws, "spa.book");

  const { current, properties } = await getCurrentProperty(ws);
  const placeName = new Map(properties.map((p) => [p.id, p.name]));
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} />
        <EmptyState title={ts("noProperty")} />
      </div>
    );
  }
  if (!canSee) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader eyebrow={current.name} title={t("title")} />
        <SpaTabs ws={ws} />
        <EmptyState title={t("noAccess")} />
      </div>
    );
  }
  const supabase = await createClient();
  const hasFinance = ws.enabledModules.has("finance");
  const pricing = canManage && hasFinance;
  const missing = pricing && sp.price === "missing";
  const [here, setup, unpriced] = await Promise.all([
    loadVouchers(ws, supabase, current.id),
    loadSetupLists(ws, supabase, current.id),
    pricing ? loadUnpriced(ws, supabase) : { failed: false, vouchers: [], count: 0 },
  ]);
  const list = missing ? unpriced : here;
  const treatmentName = new Map(setup.treatments.map((tr) => [tr.id, tr.name]));
  const failed = here.failed || setup.failed || unpriced.failed;
  const describe = (v: { kind: string; treatment_id: string | null; balance_pence: number }) =>
    v.kind === "treatment"
      ? t("treatmentVoucher", {
          treatment: treatmentName.get(v.treatment_id ?? "") ?? "",
          balance: formatPence(v.balance_pence),
        })
      : t("valueVoucher", { balance: formatPence(v.balance_pence) });
  const base = `/app/${ws.organisation.slug}/spa/vouchers`;
  const paid = (pence: number | null) =>
    pence === null
      ? t("paid.notRecorded")
      : pence
        ? t("paid.was", { amount: formatPence(pence) })
        : t("paid.wasFree");
  const issuing = canManage && sp.new === "1";
  const expired = (expires: string) => expires < today;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          canManage && !issuing ? (
            <Button asChild>
              <Link href={`${base}?new=1`}>{t("issueTitle")}</Link>
            </Button>
          ) : undefined
        }
      />
      <SpaTabs ws={ws} />

      {issuing ? (
        <TintBox heading="h2" tone="mauve" title={t("issueTitle")} description={t("issueBody")}>
          <BoxBody>
            <IssueVoucherForm
              orgSlug={ws.organisation.slug}
              locationId={current.id}
              locationName={current.name}
              treatments={setup.treatments.filter((tr) => !tr.archived_at)}
              minExpiry={today}
              askPrice={hasFinance}
            />
            <Button asChild variant="secondary" className="self-start">
              <Link href={base}>{tc("cancel")}</Link>
            </Button>
          </BoxBody>
        </TintBox>
      ) : null}

      <VoucherLookup
        orgSlug={ws.organisation.slug}
        today={today}
        treatmentNames={Object.fromEntries(treatmentName)}
      />

      {failed ? (
        <Alert tone="danger">{ts("loadFailed")}</Alert>
      ) : (
        <ListRows
          title={t(missing ? "paid.missingTitle" : "listTitle")}
          count={missing ? unpriced.count : list.vouchers.length}
          description={unpriced.count ? t("paid.missing", { count: unpriced.count }) : undefined}
          action={
            missing || unpriced.count ? (
              <Button asChild size="sm" variant="secondary">
                <Link href={missing ? base : `${base}?price=missing`}>
                  {missing ? t("paid.showAll") : t("paid.showMissing", { count: unpriced.count })}
                </Link>
              </Button>
            ) : undefined
          }
        >
          {list.vouchers.length ? (
            list.vouchers.map((v) => {
              const row = {
                title: <span className="tracking-wider">{v.code}</span>,
                meta: [
                  describe(v),
                  hasFinance ? paid(v.paid_pence) : null,
                  t("expiresOn", { date: formatDate(v.expires_on) }),
                  v.location_id === current.id
                    ? null
                    : v.location_id
                      ? placeName.get(v.location_id)
                      : t("allProperties"),
                  v.buyer_name ? t("boughtBy", { name: v.buyer_name }) : null,
                  v.voided_reason ? t("voidedBecause", { reason: v.voided_reason }) : null,
                ]
                  .filter(Boolean)
                  .join(" · "),
                word:
                  v.status === "active" && expired(v.expires_on)
                    ? t("expired")
                    : t(`statuses.${v.status}`),
                alert: v.status === "void",
              };
              return pricing || (canManage && v.status !== "void") ? (
                <OpenRow key={v.id} {...row}>
                  <div className="flex flex-col gap-6">
                    {pricing ? (
                      <div className="flex flex-col gap-3">
                        <h3 className="font-bold">{t("paid.recordTitle", { code: v.code })}</h3>
                        <VoucherPriceForm
                          key={`${v.paid_pence} ${v.paid_on} ${v.paid_by}`}
                          orgSlug={ws.organisation.slug}
                          voucher={v}
                          today={today}
                        />
                      </div>
                    ) : null}
                    {v.status !== "void" ? (
                      <div className="flex flex-col gap-3">
                        <h3 className="font-bold">{t("voidTitle", { code: v.code })}</h3>
                        <VoidVoucherForm orgSlug={ws.organisation.slug} voucherId={v.id} />
                      </div>
                    ) : null}
                  </div>
                </OpenRow>
              ) : (
                <ActionRow key={v.id} {...row} />
              );
            })
          ) : (
            <EmptyState
              title={t(missing ? "paid.missingNone" : "emptyTitle")}
              body={missing ? undefined : t("emptyBody")}
            />
          )}
        </ListRows>
      )}
    </div>
  );
}
