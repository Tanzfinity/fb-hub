import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert, Badge } from "@/components/ui/feedback";
import { ActionRow, BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import Link from "@/components/ui/link";
import { TintBox } from "@/components/ui/tint-box";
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
      {item.superseded_by ? (
        <Alert tone="warning" live={false}>
          {t("item.replacedBy")}{" "}
          <Link
            href={`/app/${orgSlug}/regulatory/item/${item.superseded_by}`}
            className="font-semibold underline underline-offset-4"
          >
            {t("item.replacedByLink")}
          </Link>
        </Alert>
      ) : null}
      {item.simulated ? (
        <Alert tone="warning" live={false}>
          {t("item.simulated")}
        </Alert>
      ) : null}

      {item.changes_not_applied ? (
        <Alert tone="warning" live={false}>
          {t("item.changesNotApplied")}
        </Alert>
      ) : null}

      <TintBox heading="h2" tone="peach" title={t("item.factsTitle")}>
        <FactRows
          facts={[
            {
              label: t("item.status"),
              value: (
                <span className="flex flex-wrap justify-end gap-x-2">
                  <Badge
                    tone={
                      item.status === "verified" ? "success" : unverified ? "neutral" : "warning"
                    }
                  >
                    {t(`item.statuses.${item.status}`)}
                  </Badge>
                  {unverified ? <Badge tone="neutral">{t("unverified")}</Badge> : null}
                  {item.withdrawn_at ? (
                    <Badge tone="danger">
                      {t("item.withdrawn", { date: formatDate(item.withdrawn_at) })}
                    </Badge>
                  ) : null}
                </span>
              ),
            },
            ...facts.map(([label, value]) => ({ label, value })),
          ]}
        />
        <OpenRows>
          <Record
            title={t("item.versionsTitle")}
            empty={t("item.noVersions")}
            rows={detail.versions.map((v) => [
              t("item.version", { n: v.version_no }),
              t(`item.changeKinds.${v.change_kind}`),
              formatDateTime(v.retrieved_at),
            ])}
          />
          <Record
            title={t("item.verificationTitle")}
            empty={t("item.noVerification")}
            rows={detail.verifications.map((v) => [
              t(`item.decisions.${v.decision}`),
              t("item.version", { n: v.version_no }),
              formatDateTime(v.created_at),
            ])}
          />
          <Record
            title={t("item.sightingsTitle")}
            empty={t("item.noSightings")}
            rows={detail.sightings.map((x) => [x.source, formatDateTime(x.seen_at)])}
          />
          <Record
            title={t("item.historyTitle")}
            empty={t("item.noHistory")}
            rows={detail.events.map((e) => [
              t(`item.eventKinds.${e.kind}`),
              formatDateTime(e.created_at),
            ])}
          />
        </OpenRows>
      </TintBox>

      {detail.explanation ? (
        <ExplanationCard
          explanation={detail.explanation}
          headings={
            new Map(detail.sections.filter((s) => s.heading).map((s) => [s.anchor, s.heading!]))
          }
          labels={explanationLabels(t)}
        />
      ) : null}
      <TintBox heading="h2" tone="cream" title={t("item.assessmentTitle")}>
        {detail.assessments.length === 0 ? (
          <BoxBody>
            <p className="text-muted-foreground">{t("item.noAssessment")}</p>
          </BoxBody>
        ) : (
          <ul className="divide-border border-border divide-y border-t">
            {detail.assessments.map((a) => (
              <li key={a.id}>
                <ActionRow
                  title={
                    a.location_id
                      ? (propertyName.get(a.location_id) ?? "—")
                      : t("item.allProperties")
                  }
                  meta={
                    <>
                      {formatDate(a.decided_at)}
                      {a.notes ? <p className="whitespace-pre-line">{a.notes}</p> : null}
                    </>
                  }
                  word={t(`item.businessStatuses.${a.status}`)}
                />
              </li>
            ))}
          </ul>
        )}
        {assess && item.status !== "verified" ? (
          <BoxBody>
            <p className="text-muted-foreground">{t("assess.notVerifiedYet")}</p>
          </BoxBody>
        ) : null}
        {assess && item.status === "verified" ? (
          <OpenRows className="rounded-none">
            <OpenRow title={t("assess.title")}>
              <p className="text-muted-foreground mb-3 text-sm">{t("assess.hint")}</p>
              <AssessForm
                orgSlug={ws.organisation.slug}
                itemId={item.id}
                properties={properties}
                defaultAreas={firstCategory ? categoryAreas[firstCategory] : []}
              />
            </OpenRow>
          </OpenRows>
        ) : null}
        <h3 className="border-border border-t px-5 pt-4 pb-2 font-bold">
          {t("item.obligationsTitle")}
        </h3>
        {obligations.length === 0 ? (
          <p className="text-muted-foreground px-5 pb-4">{t("item.noObligations")}</p>
        ) : null}
        <OpenRows>
          {obligations.map((o) => {
            const links = controlLinks?.filter((l) => l.obligationId === o.id);
            const canEdit = assess && item.status === "verified";
            const facts = {
              title: <span className="whitespace-pre-line">{o.requirement}</span>,
              meta: [
                o.review_due ? t("workspace.reviewDue", { date: formatDate(o.review_due) }) : null,
                links?.length === 0 ? t("controls.none") : null,
              ]
                .filter(Boolean)
                .join(" · "),
              word: t(`workspace.obligationStatus.${o.status}`),
            };
            // Nothing to open: only the facts.
            if (!(controlOptions && links) && !canEdit) return <ActionRow key={o.id} {...facts} />;
            return (
              <OpenRow key={o.id} {...facts}>
                <div className="flex flex-col gap-4">
                  {controlOptions && links ? (
                    <ControlPicker
                      orgSlug={ws.organisation.slug}
                      target={{ obligationId: o.id }}
                      links={links}
                      options={controlOptions}
                      canEdit={assess}
                    />
                  ) : null}
                  {canEdit ? (
                    <div className="border-border flex flex-col gap-3 border-t pt-4">
                      <h4 className="font-semibold">{t("obligation.editTitle")}</h4>
                      <ObligationForm orgSlug={ws.organisation.slug} itemId={item.id} values={o} />
                    </div>
                  ) : null}
                </div>
              </OpenRow>
            );
          })}
          {assess && item.status === "verified" ? (
            <OpenRow title={t("obligation.title")}>
              <ObligationForm orgSlug={ws.organisation.slug} itemId={item.id} />
            </OpenRow>
          ) : null}
        </OpenRows>
      </TintBox>

      <TintBox
        heading="h2"
        tone="peach"
        title={t("item.readerTitle")}
        description={
          current ? t("item.retrieved", { date: formatDateTime(current.retrieved_at) }) : undefined
        }
      >
        <BoxBody>
          {detail.sections.length === 0 ? (
            <>
              <p className="text-muted-foreground">{t("item.noText")}</p>
              {official ? (
                <a
                  href={official}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-accent-text inline-flex min-h-11 items-center self-start font-semibold hover:underline"
                >
                  {t("reader.official")}
                  <span className="sr-only"> {t("card.opensInNewTab")}</span>
                </a>
              ) : null}
            </>
          ) : (
            <Reader
              sections={detail.sections}
              officialUrl={item.canonical_url}
              canonicalUrl={item.canonical_url}
              changedAnchors={detail.changedAnchors}
              labels={readerLabels(t)}
            />
          )}
        </BoxBody>
        {detail.removedSections.length ? (
          <BoxBody>
            <h3 className="font-bold">{t("reader.removedTitle")}</h3>
            <p className="text-muted-foreground text-sm">{t("reader.removedHint")}</p>
            {detail.removedSections.map((r) => (
              <div key={r.anchor} className="flex max-w-prose flex-col gap-1">
                {r.heading ? <h4 className="text-sm font-semibold">{r.heading}</h4> : null}
                <p className="text-muted-foreground text-sm leading-relaxed break-words whitespace-pre-line">
                  {r.body}
                </p>
              </div>
            ))}
          </BoxBody>
        ) : null}
      </TintBox>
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

/** One part of the document's record: how many entries, and the entries when it is opened. */
function Record({ title, empty, rows }: { title: string; empty: string; rows: string[][] }) {
  return (
    <OpenRow title={title} word={rows.length}>
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {rows.map(([what, ...rest], i) => (
            <li key={i}>
              <span className="font-semibold">{what}</span>
              <span className="text-muted-foreground"> · {rest.join(" · ")}</span>
            </li>
          ))}
        </ul>
      )}
    </OpenRow>
  );
}
