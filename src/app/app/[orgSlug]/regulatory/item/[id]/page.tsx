import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ExternalLink } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { SectionHeading } from "@/components/ui/section-heading";
import { ForbiddenError } from "@/core/permissions";
import { listMyProperties } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime } from "@/core/time";
import { categoryAreas, isRegCategory } from "@/modules/regulatory/categories";
import { AssessForm } from "@/modules/regulatory/components/assess-form";
import { ControlPicker } from "@/modules/regulatory/components/control-picker";
import { ObligationForm } from "@/modules/regulatory/components/obligation-form";
import { loadControlLinks, loadControlOptions } from "@/modules/regulatory/controls";
import { ExplanationCard } from "@/modules/regulatory/components/explanation-card";
import { Reader } from "@/modules/regulatory/components/reader";
import { loadItem, loadObligations } from "@/modules/regulatory/items";
import { officialLink } from "@/modules/regulatory/links";
import { isUnverified, type PlatformStatus } from "@/modules/regulatory/status";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("regulatory");
  return { title: t("title") };
}

/**
 * One official document: Taventra's facts, the official text in the reader, its versions and
 * where it was seen, Taventra's verification, and the business's own assessment and
 * obligations. Facts come from Taventra; decisions are the business's.
 */
export default async function RegulatoryItemPage({
  params,
}: PageProps<"/app/[orgSlug]/regulatory/item/[id]">) {
  const { orgSlug, id } = await params;
  if (!UUID.test(id)) notFound();
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "regulatory_intelligence");
  if (!can(ws, "regulatory.view")) throw new ForbiddenError("regulatory.view");
  const t = await getTranslations("regulatory");
  const root = `/app/${ws.organisation.slug}/regulatory`;

  const loaded = await Promise.all([
    loadItem(ws, id),
    loadObligations(ws, { itemId: id }),
    listMyProperties(ws),
  ]).catch(() => null);
  if (!loaded) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} back={{ href: root, label: t("workspace.back") }} />
        <Alert tone="danger">{t("loadError")}</Alert>
      </div>
    );
  }
  const [detail, obligations, properties] = loaded;
  if (!detail) notFound();
  const assess = can(ws, "regulatory.assess");
  const [controlOptions, controlLinks] =
    obligations.length > 0
      ? await Promise.all([
          loadControlOptions(ws),
          loadControlLinks(
            ws,
            obligations.map((o) => o.id),
          ),
        ]).catch(() => [null, null] as const)
      : [null, null];
  const { item } = detail;
  const firstCategory = item.categories.find(isRegCategory);
  const back = firstCategory
    ? { href: `${root}/${firstCategory}`, label: t(`categories.${firstCategory}`) }
    : { href: root, label: t("workspace.back") };
  const unverified = isUnverified(item.status as PlatformStatus);
  const propertyName = new Map(properties.map((p) => [p.id, p.name]));
  const official = officialLink(item.canonical_url, item.canonical_url);
  const current = detail.versions.find((v) => v.id === item.current_version_id);
  const nations =
    item.jurisdictions.length === 0 || item.jurisdictions.length === 4
      ? t("item.allNations")
      : item.jurisdictions.map((n) => t(`nations.${n}`)).join(", ");

  const facts: [string, string][] = [
    [t("item.authority"), item.authority ?? "—"],
    [t("item.type"), item.doc_type ? t(`docTypes.${item.doc_type}`) : "—"],
    [t("item.nations"), nations],
    [t("item.published"), item.published_at ? formatDate(item.published_at) : "—"],
    [t("item.effective"), item.effective_from ? formatDate(item.effective_from) : "—"],
    [t("item.firstSeen"), formatDate(item.first_seen_at)],
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={item.title} back={back} />
      {item.simulated ? (
        <Alert tone="warning" live={false}>
          {t("item.simulated")}
        </Alert>
      ) : null}

      <Card>
        <CardContent className="flex flex-col gap-4 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold">{t("item.factsTitle")}</h2>
            <Badge
              tone={item.status === "verified" ? "success" : unverified ? "neutral" : "warning"}
            >
              {t(`item.statuses.${item.status}`)}
            </Badge>
            {unverified ? <Badge tone="neutral">{t("unverified")}</Badge> : null}
            {item.withdrawn_at ? (
              <Badge tone="danger">
                {t("item.withdrawn", { date: formatDate(item.withdrawn_at) })}
              </Badge>
            ) : null}
          </div>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {facts.map(([label, value]) => (
              <div key={label} className="flex flex-col gap-0.5">
                <dt className="text-muted-foreground text-xs font-semibold">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <section className="flex flex-col gap-3">
        <SectionHeading title={t("item.readerTitle")} />
        {item.changes_not_applied ? (
          <Alert tone="warning" live={false}>
            {t("item.changesNotApplied")}
          </Alert>
        ) : null}
        {detail.explanation ? (
          <ExplanationCard
            explanation={detail.explanation}
            headings={
              new Map(detail.sections.filter((s) => s.heading).map((s) => [s.anchor, s.heading!]))
            }
            labels={explanationLabels(t)}
          />
        ) : null}
        {current ? (
          <p className="text-muted-foreground text-xs">
            {t("item.retrieved", { date: formatDateTime(current.retrieved_at) })}
          </p>
        ) : null}
        <Card>
          <CardContent className="p-5">
            {detail.sections.length === 0 ? (
              <div className="flex flex-col gap-3">
                <p className="text-muted-foreground text-sm">{t("item.noText")}</p>
                {official ? (
                  <a
                    href={official}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-accent-text inline-flex min-h-11 items-center gap-2 self-start text-sm font-semibold hover:underline"
                  >
                    {t("reader.official")}
                    <ExternalLink className="size-4" aria-hidden />
                    <span className="sr-only"> {t("card.opensInNewTab")}</span>
                  </a>
                ) : null}
              </div>
            ) : (
              <Reader
                sections={detail.sections}
                officialUrl={item.canonical_url}
                canonicalUrl={item.canonical_url}
                changedAnchors={detail.changedAnchors}
                labels={readerLabels(t)}
              />
            )}
          </CardContent>
        </Card>
        {detail.removedSections.length ? (
          <Card>
            <CardContent className="flex flex-col gap-4 p-5">
              <h3 className="text-base font-bold">{t("reader.removedTitle")}</h3>
              <p className="text-muted-foreground text-sm">{t("reader.removedHint")}</p>
              {detail.removedSections.map((r) => (
                <div key={r.anchor} className="flex flex-col gap-1">
                  {r.heading ? <h4 className="text-sm font-semibold">{r.heading}</h4> : null}
                  <p className="text-muted-foreground text-sm leading-relaxed break-words whitespace-pre-line">
                    {r.body}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>
        ) : null}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={t("item.assessmentTitle")}>
          {assess ? (
            item.status === "verified" ? (
              <details className="border-border rounded-md border p-3">
                <summary className="min-h-11 cursor-pointer content-center font-semibold">
                  {t("assess.title")}
                </summary>
                <p className="text-muted-foreground my-2 text-sm">{t("assess.hint")}</p>
                <AssessForm
                  orgSlug={ws.organisation.slug}
                  itemId={item.id}
                  properties={properties}
                  defaultAreas={firstCategory ? categoryAreas[firstCategory] : []}
                />
              </details>
            ) : (
              <p className="text-muted-foreground text-sm">{t("assess.notVerifiedYet")}</p>
            )
          ) : null}
          {detail.assessments.length === 0 ? (
            <Empty>{t("item.noAssessment")}</Empty>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {detail.assessments.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">
                    {a.location_id
                      ? (propertyName.get(a.location_id) ?? "—")
                      : t("item.allProperties")}
                  </span>
                  <Badge tone={a.status === "action_required" ? "warning" : "neutral"}>
                    {t(`item.businessStatuses.${a.status}`)}
                  </Badge>
                  <span className="text-muted-foreground text-xs">{formatDate(a.decided_at)}</span>
                  {a.notes ? <p className="w-full whitespace-pre-line">{a.notes}</p> : null}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title={t("item.obligationsTitle")}>
          {obligations.length === 0 ? (
            <Empty>{t("item.noObligations")}</Empty>
          ) : (
            <ul className="flex flex-col gap-4 text-sm">
              {obligations.map((o) => (
                <li
                  key={o.id}
                  className="border-border flex flex-col gap-2 border-b pb-4 last:border-0"
                >
                  <p className="whitespace-pre-line">{o.requirement}</p>
                  <p className="text-muted-foreground flex flex-wrap gap-2 text-xs">
                    <Badge tone={o.status === "action_required" ? "warning" : "neutral"}>
                      {t(`workspace.obligationStatus.${o.status}`)}
                    </Badge>
                    {o.review_due ? (
                      <span>{t("workspace.reviewDue", { date: formatDate(o.review_due) })}</span>
                    ) : null}
                  </p>
                  {controlOptions && controlLinks ? (
                    <ControlPicker
                      orgSlug={ws.organisation.slug}
                      target={{ obligationId: o.id }}
                      links={controlLinks.filter((l) => l.obligationId === o.id)}
                      options={controlOptions}
                      canEdit={assess}
                    />
                  ) : null}
                  {assess && item.status === "verified" ? (
                    <details>
                      <summary className="text-accent-text min-h-11 cursor-pointer content-center font-semibold">
                        {t("obligation.editTitle")}
                      </summary>
                      <ObligationForm orgSlug={ws.organisation.slug} itemId={item.id} values={o} />
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {assess && item.status === "verified" ? (
            <details className="border-border rounded-md border p-3">
              <summary className="min-h-11 cursor-pointer content-center font-semibold">
                {t("obligation.title")}
              </summary>
              <ObligationForm orgSlug={ws.organisation.slug} itemId={item.id} />
            </details>
          ) : null}
        </Panel>
        <Panel title={t("item.versionsTitle")}>
          {detail.versions.length === 0 ? (
            <Empty>{t("item.noVersions")}</Empty>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {detail.versions.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{t("item.version", { n: v.version_no })}</span>
                  <span>{t(`item.changeKinds.${v.change_kind}`)}</span>
                  <span className="text-muted-foreground text-xs">
                    {formatDateTime(v.retrieved_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title={t("item.verificationTitle")}>
          {detail.verifications.length === 0 ? (
            <Empty>{t("item.noVerification")}</Empty>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {detail.verifications.map((v, i) => (
                <li key={i} className="flex flex-wrap items-center gap-2">
                  <Badge tone={v.decision === "verified" ? "success" : "warning"}>
                    {t(`item.decisions.${v.decision}`)}
                  </Badge>
                  <span>{t("item.version", { n: v.version_no })}</span>
                  <span className="text-muted-foreground text-xs">
                    {formatDateTime(v.created_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title={t("item.sightingsTitle")}>
          {detail.sightings.length === 0 ? (
            <Empty>{t("item.noSightings")}</Empty>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {detail.sightings.map((s, i) => (
                <li key={i} className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{s.source}</span>
                  <span className="text-muted-foreground text-xs">{formatDateTime(s.seen_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title={t("item.historyTitle")}>
          {detail.events.length === 0 ? (
            <Empty>{t("item.noHistory")}</Empty>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {detail.events.map((e, i) => (
                <li key={i} className="flex flex-wrap items-center gap-2">
                  <span>{t(`item.eventKinds.${e.kind}`)}</span>
                  <span className="text-muted-foreground text-xs">
                    {formatDateTime(e.created_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <p className="text-muted-foreground text-xs">{t("notLegalAdvice")}</p>
      <p className="text-muted-foreground text-xs">{t("licence")}</p>
    </div>
  );
}

type T = Awaited<ReturnType<typeof getTranslations<"regulatory">>>;

function readerLabels(t: T) {
  return {
    contents: t("reader.contents"),
    search: t("reader.search"),
    noMatches: t("reader.noMatches"),
    official: t("reader.official"),
    opensInNewTab: t("card.opensInNewTab"),
    changed: t("reader.changed"),
  };
}

function explanationLabels(t: T) {
  return {
    title: t("explanation.title"),
    practice: t("explanation.practice"),
    live: t("explanation.live"),
    points: t("explanation.points"),
    duties: t("explanation.duties"),
    dates: t("explanation.dates"),
    stillToVerify: t("explanation.stillToVerify"),
    seeSection: (section: string) => t("explanation.seeSection", { section }),
    dateKinds: {
      in_force: t("explanation.dateKinds.in_force"),
      deadline: t("explanation.dateKinds.deadline"),
      consultation_closes: t("explanation.dateKinds.consultation_closes"),
      other: t("explanation.dateKinds.other"),
    },
    infoOnly: t("explanation.infoOnly"),
  };
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-3 p-5">
        <h2 className="text-base font-bold">{title}</h2>
        {children}
      </CardContent>
    </Card>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-muted-foreground text-sm">{children}</p>;
}
