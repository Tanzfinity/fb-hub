import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Gift, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { SpaTabs } from "@/components/app-shell/section-tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { LIST_ICON_TONE } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
import { formatPence } from "@/core/money";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatLongDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { IssueVoucherForm, VoidVoucherForm } from "@/modules/spa/components/booking-forms";
import { VoucherLookup } from "@/modules/spa/components/voucher-lookup";
import { loadSetupLists, loadVouchers } from "@/modules/spa/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("spa.vouchers");
  return { title: t("title") };
}

/** Gift vouchers sold in person: look one up (spa.book), issue and void (spa.manage). */
export default async function SpaVouchersPage({
  params,
}: PageProps<"/app/[orgSlug]/spa/vouchers">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "spa");
  const t = await getTranslations("spa.vouchers");
  const ts = await getTranslations("spa");
  const today = londonToday();
  const canManage = can(ws, "spa.manage");
  const canSee = canManage || can(ws, "spa.book");

  const { current } = await getCurrentProperty(ws);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader kicker={formatLongDate(new Date())} title={t("title")} />
        <EmptyState icon={Sparkles} title={ts("noProperty")} />
      </div>
    );
  }
  if (!canSee) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader kicker={current.name} title={t("title")} />
        <SpaTabs ws={ws} />
        <EmptyState icon={Gift} title={t("noAccess")} />
      </div>
    );
  }
  const supabase = await createClient();
  const [list, setup] = await Promise.all([
    loadVouchers(ws, supabase, current.id),
    loadSetupLists(ws, supabase, current.id),
  ]);
  const treatmentName = new Map(setup.treatments.map((tr) => [tr.id, tr.name]));
  const failed = list.failed || setup.failed;
  const describe = (v: { kind: string; treatment_id: string | null; balance_pence: number }) =>
    v.kind === "treatment"
      ? t("treatmentVoucher", {
          treatment: treatmentName.get(v.treatment_id ?? "") ?? "",
          balance: formatPence(v.balance_pence),
        })
      : t("valueVoucher", { balance: formatPence(v.balance_pence) });
  const expired = (expires: string) => expires < today;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date())} · ${current.name}`}
        title={t("title")}
        description={t("description")}
      />
      <SpaTabs ws={ws} />

      <Card>
        <CardHeader>
          <CardTitle>{t("lookupTitle")}</CardTitle>
          <CardDescription>{t("lookupBody")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <VoucherLookup
            orgSlug={ws.organisation.slug}
            today={today}
            treatmentNames={Object.fromEntries(treatmentName)}
          />
        </CardContent>
      </Card>

      <section aria-labelledby="spa-vouchers" className="flex flex-col gap-3">
        <SectionHeading
          id="spa-vouchers"
          title={t("listTitle")}
          count={failed ? undefined : list.vouchers.length}
        />
        {failed ? (
          <Alert tone="danger">{ts("loadFailed")}</Alert>
        ) : list.vouchers.length ? (
          <ul
            aria-label={t("listTitle")}
            className="border-border bg-surface divide-border divide-y overflow-hidden rounded-[20px] border"
          >
            {list.vouchers.map((v) => (
              <li key={v.id} className="flex flex-col gap-3 px-4 py-3">
                <div className="flex items-center gap-3">
                  <span
                    className={cn(
                      "inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] [&_svg]:size-4",
                      LIST_ICON_TONE[v.status === "active" ? "accent" : "neutral"],
                    )}
                  >
                    <Gift aria-hidden />
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <p className="font-mono text-sm font-semibold tracking-wider sm:text-[15px]">
                      {v.code}
                    </p>
                    <p className="text-muted-foreground text-[13px] break-words">
                      {[
                        describe(v),
                        t("expiresOn", { date: formatDate(v.expires_on) }),
                        v.location_id ? null : t("allProperties"),
                        v.buyer_name ? t("boughtBy", { name: v.buyer_name }) : null,
                        v.voided_reason ? t("voidedBecause", { reason: v.voided_reason }) : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <Badge
                    tone={
                      v.status === "active" && !expired(v.expires_on)
                        ? "success"
                        : v.status === "void"
                          ? "danger"
                          : "neutral"
                    }
                  >
                    {v.status === "active" && expired(v.expires_on)
                      ? t("expired")
                      : t(`statuses.${v.status}`)}
                  </Badge>
                </div>
                {canManage && v.status !== "void" ? (
                  <details>
                    <summary className="text-accent-text min-h-11 cursor-pointer content-center text-sm font-semibold">
                      {t("voidTitle", { code: v.code })}
                    </summary>
                    <div className="pt-3">
                      <VoidVoucherForm orgSlug={ws.organisation.slug} voucherId={v.id} />
                    </div>
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Gift} title={t("emptyTitle")} body={t("emptyBody")} />
        )}
      </section>

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("issueTitle")}</CardTitle>
            <CardDescription>{t("issueBody")}</CardDescription>
          </CardHeader>
          <CardContent>
            <IssueVoucherForm
              orgSlug={ws.organisation.slug}
              locationId={current.id}
              locationName={current.name}
              treatments={setup.treatments.filter((tr) => !tr.archived_at)}
              minExpiry={today}
            />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
