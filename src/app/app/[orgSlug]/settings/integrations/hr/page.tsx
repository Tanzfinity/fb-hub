import type { Metadata } from "next";
import { Building2, EyeOff, FlaskConical, Layers } from "lucide-react";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ActionRow, BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { StatTile, StatTileRow } from "@/components/ui/stat-tile";
import { TintBox } from "@/components/ui/tint-box";
import { HR_KINDS, type HrKind } from "@/core/integrations/hr/shape";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate } from "@/core/time";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { addPractice, disconnectPartner } from "@/modules/hr/partners/actions";
import { BringInForm } from "@/modules/hr/partners/components/bring-in-form";
import { FieldRows } from "@/modules/hr/partners/components/field-rows";
import { LayoutView } from "@/modules/hr/partners/components/layout-view";
import {
  MakeFileForm,
  SendForm,
  type SourceOption,
} from "@/modules/hr/partners/components/send-forms";
import { SentRows } from "@/modules/hr/partners/components/sent-rows";
import { WaitingBox } from "@/modules/hr/partners/components/waiting-box";
import {
  HR_PARTNERS_PATH,
  mayUse,
  notSent,
  VIEWS,
  type Batch,
  type HrPartners,
  type Sources,
  type View,
  type Waiting,
} from "@/modules/hr/partners/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.partners");
  return { title: t("title") };
}

/**
 * HR connections: what may be sent to payroll, pension, job and health companies, by a connection or by a file. No
 * real company can be connected yet; practice ones get made-up people. Needs integrations.manage, HR or pay, and
 * two-step sign-in. The database asks for the same again.
 */
export default async function HrConnectionsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/settings/integrations/hr">) {
  const [{ orgSlug }, sp] = await Promise.all([params, searchParams]);
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "hr_pay");
  if (!can(ws, "integrations.manage") || !(can(ws, "hr.view") || can(ws, "pay.manage"))) notFound();
  const t = await getTranslations("hr.partners");
  const slug = ws.organisation.slug;
  const self = `/app/${slug}${HR_PARTNERS_PATH}`;
  const back = { href: `/app/${slug}/settings/integrations`, label: t("back") };
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} description={t("description")} back={back} />
        <MfaRequired next={self} />
      </div>
    );
  const view: View = VIEWS.find((v) => v === sp.view) ?? "connections";
  const org = { p_org: ws.organisation.id };
  const supabase = await createClient();
  const [main, history, sourcesRes, waitingRes] = await Promise.all([
    loaded(supabase.rpc("hr_partners", org)),
    loaded(supabase.rpc("hr_partner_history", org)),
    loaded(supabase.rpc("hr_partner_sources", org)),
    // Opening this is written in the access log, so only where it is shown.
    view === "connections" ? loaded(supabase.rpc("hr_partner_inbox", org)) : null,
  ]);
  const d = main.data as unknown as HrPartners;
  const batches = history.data as unknown as Batch[];
  const sources = sourcesRes.data as unknown as Sources;
  const waiting = (waitingRes?.data ?? []) as unknown as Waiting[];

  const real = d.connections.filter((c) => !c.practice).length;
  // The figure is about one set of choices: the first connection, or else the payroll file.
  const shown = d.connections[0] ?? { kind: "payroll" as const, choices: d.files.payroll.choices };
  const practice = d.connections.filter((c) => c.practice).length;
  const options = (kind: HrKind, location: string | null = null): SourceOption[] => {
    if (kind === "payroll" || kind === "pension")
      return sources.pay_runs
        .filter((r) => !location || r.location_id === location)
        .map((r) => ({
          id: r.id,
          label: [
            t("fromTo", { from: formatDate(r.from), to: formatDate(r.to) }),
            r.location ?? t("allProperties"),
            t("people", { n: r.people, kind }),
          ].join(" · "),
        }));
    if (kind === "health_scheme")
      return sources.benefits
        .filter((b) => b.kind === "health")
        .map((b) => ({ id: b.id, label: b.name }));
    return sources.vacancies
      .filter((v) => !location || v.location_id === location)
      .map((v) => ({ id: v.id, label: `${v.name} · ${v.location}` }));
  };
  const canPractise = d.platform_on && d.practice_on && d.whole;
  const mayAdd = (kind: HrKind) =>
    canPractise &&
    d.providers.some((p) => p.kind === kind && p.practice && p.enabled) &&
    !d.connections.some((c) => c.kind === kind && c.practice);
  const tabs = (["connections", "files", "sent"] as const).map((v) => ({
    href: v === "connections" ? self : `${self}?view=${v}`,
    label: t(`tabs.${v}`),
    active: view === v,
  }));

  const sentBox = (list: Batch[], more: boolean) => (
    <TintBox
      heading="h2"
      tone="mauve"
      title={t("sent")}
      count={batches.length}
      description={t("sentHint")}
      action={
        more ? (
          <Link
            href={`${self}?view=sent`}
            className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
          >
            {t("seeAll")}
          </Link>
        ) : undefined
      }
    >
      <SentRows slug={slug} batches={list} headingId={view} />
    </TintBox>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        back={back}
        actions={
          <>
            <Button asChild variant="secondary">
              <Link href={`${self}?view=layout`}>{t("layout")}</Link>
            </Button>
            <Button asChild>
              <Link href={`${self}?view=files`}>{t("makeFile")}</Link>
            </Button>
          </>
        }
      />
      <Card>
        <StatTileRow>
          <StatTile
            icon={Building2}
            label={t("tiles.real")}
            value={real}
            footnote={t("tiles.realNote")}
          />
          <StatTile
            icon={FlaskConical}
            label={t("tiles.practice")}
            value={practice}
            footnote={t("tiles.practiceNote")}
          />
          <StatTile
            icon={Layers}
            label={t("tiles.kinds")}
            value={HR_KINDS.length}
            footnote={t("tiles.kindsNote")}
          />
          <StatTile
            icon={EyeOff}
            label={t("tiles.notSent")}
            value={notSent(shown.choices)}
            footnote={t("tiles.notSentNote", { name: t(`kinds.${shown.kind}`) })}
          />
        </StatTileRow>
      </Card>
      <LinkTabs tabs={tabs} label={t("title")} />
      {d.whole ? null : (
        <Alert tone="info" live={false}>
          {t("readOnly")}
        </Alert>
      )}
      {view === "connections" ? (
        <>
          <WaitingBox slug={slug} items={waiting} benefits={sources.benefits} />
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-6">
              <TintBox heading="h2" tone="peach" title={t("who")} description={t("whoHint")}>
                <div className="divide-border border-border divide-y border-t">
                  {HR_KINDS.map((kind) => (
                    <ActionRow
                      key={kind}
                      title={t(`kinds.${kind}`)}
                      meta={[t(`about.${kind}`), t("noCompany")].join(" · ")}
                      word={t(
                        d.connections.some((c) => c.kind === kind && c.practice)
                          ? "practice"
                          : "byFile",
                      )}
                    >
                      {mayAdd(kind) && mayUse(d, kind) ? (
                        <ActionForm action={addPractice}>
                          <input type="hidden" name="orgSlug" value={slug} />
                          <input type="hidden" name="kind" value={kind} />
                          <SubmitButton size="md" variant="secondary">
                            <span>
                              {t("tryPractice")}
                              <span className="sr-only">, {t(`kinds.${kind}`)}</span>
                            </span>
                          </SubmitButton>
                        </ActionForm>
                      ) : null}
                    </ActionRow>
                  ))}
                  {d.platform_on && d.practice_on ? null : (
                    <p className="text-muted-foreground px-5 py-3">{t("practiceOff")}</p>
                  )}
                </div>
              </TintBox>
              {sentBox(batches.slice(0, 5), batches.length > 5)}
            </div>
            {d.connections.length === 0 ? null : (
              <TintBox
                heading="h2"
                tone="mauve"
                title={t("connected")}
                count={d.connections.length}
                description={t("connectedHint")}
              >
                <OpenRows>
                  {d.connections.map((c) => {
                    const name = t(c.practice ? "practiceName" : "realName", {
                      kind: c.practice ? t(`kinds.${c.kind}`).toLowerCase() : t(`kinds.${c.kind}`),
                    });
                    const canEdit = d.whole || c.location_id !== null;
                    const on = c.status === "active" || c.status === "error";
                    return (
                      <OpenRow
                        key={c.id}
                        phoneFit
                        open={!c.ready}
                        title={name}
                        meta={[c.location, t(`about.${c.kind}`)].filter(Boolean).join(" · ")}
                        word={t(
                          on && c.enabled && d.platform_on
                            ? c.practice
                              ? "practice"
                              : "on"
                            : "off",
                        )}
                      >
                        <div className="-mx-5 -mt-4 -mb-5">
                          <BoxBody>
                            <p>{t(c.practice ? "practiceHint" : "realHint")}</p>
                          </BoxBody>
                          <FieldRows
                            slug={slug}
                            kind={c.kind}
                            connectionId={c.id}
                            choices={c.choices}
                            data={d}
                            canEdit={canEdit}
                          />
                          {mayUse(d, c.kind) && c.ready ? (
                            <BoxBody>
                              {!d.platform_on || !on || !c.enabled ? (
                                <p>{t("switchedOff")}</p>
                              ) : (
                                <SendForm
                                  slug={slug}
                                  kind={c.kind}
                                  connectionId={c.id}
                                  practice={c.practice}
                                  sources={options(c.kind, c.location_id)}
                                />
                              )}
                            </BoxBody>
                          ) : null}
                          <BoxBody>
                            <h3 className="font-semibold">{t("stopTitle")}</h3>
                            <p>{t("stopHint")}</p>
                            <ActionForm action={disconnectPartner}>
                              <input type="hidden" name="orgSlug" value={slug} />
                              <input type="hidden" name="connectionId" value={c.id} />
                              <SubmitButton
                                variant="destructive"
                                className="self-start max-md:w-full"
                              >
                                <span>
                                  {t("disconnect")}
                                  <span className="sr-only">, {name}</span>
                                </span>
                              </SubmitButton>
                            </ActionForm>
                          </BoxBody>
                        </div>
                      </OpenRow>
                    );
                  })}
                </OpenRows>
              </TintBox>
            )}
          </div>
        </>
      ) : null}
      {view === "files" ? (
        <TintBox heading="h2" tone="peach" title={t("tabs.files")} description={t("filesHint")}>
          <OpenRows>
            {HR_KINDS.map((kind) => (
              <OpenRow
                key={kind}
                phoneFit
                title={t(`kinds.${kind}`)}
                meta={t(`about.${kind}`)}
                word={t(d.files[kind].ready ? "ready" : "chooseFirst")}
              >
                {mayUse(d, kind) ? (
                  <div className="flex flex-col gap-6">
                    {d.files[kind].ready ? (
                      <section className="flex flex-col gap-3">
                        <h3 className="font-semibold">{t("makeFile")}</h3>
                        <p>{t("safeWay")}</p>
                        <MakeFileForm slug={slug} kind={kind} sources={options(kind)} />
                      </section>
                    ) : null}
                    {d.files[kind].ready_in ? (
                      <section className="flex flex-col gap-3">
                        <h3 className="font-semibold">{t("bringIn")}</h3>
                        <p>{t("bringInHint")}</p>
                        <BringInForm slug={slug} kind={kind} />
                      </section>
                    ) : null}
                    <div className="-mx-5 -mb-5">
                      <FieldRows
                        slug={slug}
                        kind={kind}
                        choices={d.files[kind].choices}
                        data={d}
                        canEdit={d.whole}
                      />
                    </div>
                  </div>
                ) : (
                  <p>
                    {t(
                      !d.hiring_on && (kind === "job_board" || kind === "applicant_system")
                        ? "hiringOff"
                        : "notYours",
                    )}
                  </p>
                )}
              </OpenRow>
            ))}
          </OpenRows>
        </TintBox>
      ) : null}
      {view === "sent" ? sentBox(batches, false) : null}
      {view === "layout" ? <LayoutView /> : null}
    </div>
  );
}
