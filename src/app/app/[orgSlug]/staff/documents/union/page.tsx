import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatDate } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { getHrWorkspace } from "@/modules/hr/access";
import { HrDocumentsHeader } from "@/modules/hr/components/hr-documents-header";
import { GiveForm } from "@/modules/hr/statements/components/give-form";
import { StatementText } from "@/modules/hr/statements/components/statement-text";
import { UnionForm } from "@/modules/hr/statements/components/union-form";
import type { StatementList } from "@/modules/hr/statements/types";
import { twoStepOk } from "@/core/two-step";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.union");
  return { title: t("title") };
}

/** Who has been given the government's statement, who has opened it and who still needs it. */
export default async function UnionStatementPage({
  params,
}: PageProps<"/app/[orgSlug]/staff/documents/union">) {
  const { orgSlug } = await params;
  const ws = await getHrWorkspace(orgSlug);
  const t = await getTranslations("hr.union");
  const slug = ws.organisation.slug;
  const header = (
    <HrDocumentsHeader ws={ws} page="union" title={t("title")} description={t("description")} />
  );
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        {header}
        <MfaRequired next={`/app/${slug}/staff/documents/union`} />
      </div>
    );
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hr_statement_list", { p_org: ws.organisation.id });
  if (error || !data)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Alert tone="danger">{t("failed")}</Alert>
      </div>
    );
  const list = data as unknown as StatementList;
  const { edition, official } = list;
  const needs = list.people.filter((p) => p.needs);
  const now = needs.filter((p) => p.can_give);
  const given = list.people.filter((p) => p.given_on && !p.needs);
  const names = (unions: { name: string }[]) =>
    unions.length ? unions.map((u) => u.name).join(", ") : t("none");

  return (
    <div className="flex flex-col gap-6">
      {header}
      {!edition ? (
        <TintBox
          heading="h2"
          tone="peach"
          title={t("first")}
          description={list.can_edit ? t("firstHint") : t("firstOther")}
        >
          {list.can_edit ? (
            <BoxBody>
              <UnionForm orgSlug={slug} employer={ws.organisation.name} edition={null} />
            </BoxBody>
          ) : null}
        </TintBox>
      ) : null}
      {edition && now.length ? (
        <TintBox
          heading="h2"
          tone="peach"
          title={t("needs")}
          count={now.length}
          description={t("needsHint")}
        >
          <GiveForm orgSlug={slug} people={now} today={list.today} />
        </TintBox>
      ) : (
        <ListRows
          title={t("needs")}
          count={needs.length}
          description={needs.length ? t(edition ? "fromJanuary" : "needsHint") : undefined}
        >
          {needs.length ? (
            needs.map((p) => (
              <ListRow
                key={p.membership_id}
                title={p.name}
                meta={p.due_on ? t("give.by", { date: formatDate(p.due_on) }) : undefined}
                fullTitle
              />
            ))
          ) : (
            <EmptyState title={t("needsNone")} />
          )}
        </ListRows>
      )}
      {given.length ? (
        <ListRows title={t("given")} count={given.length} tone="mauve" description={t("givenHint")}>
          {given.map((p) => (
            <ListRow
              key={p.membership_id}
              title={p.name}
              meta={t("givenOn", {
                date: formatDate(p.given_on),
                how: t(`give.ways.${p.how ?? "app"}`),
              })}
              status={
                p.how === "app"
                  ? p.opened
                    ? { label: t("opened"), tone: "success" }
                    : { label: t("notOpened"), tone: "neutral" }
                  : { label: t("cantSee"), tone: "neutral" }
              }
              fullTitle
              phoneFit
            />
          ))}
        </ListRows>
      ) : null}
      {edition ? (
        <TintBox heading="h2" tone="cream" title={t("details")}>
          <FactRows
            phoneFit
            facts={[
              { label: t("form.employer"), value: edition.employer },
              { label: t("recognisedFact"), value: names(edition.unions) },
              { label: t("accessFact"), value: names(edition.access_unions) },
              { label: t("checkedOn"), value: formatDate(edition.confirmed_at) },
            ]}
          />
          <OpenRows>
            {list.can_edit ? (
              <OpenRow title={t("change")} meta={t("changeHint")} openLabel={t("changeOpen")}>
                <UnionForm
                  key={edition.number}
                  orgSlug={slug}
                  employer={ws.organisation.name}
                  edition={edition}
                />
              </OpenRow>
            ) : null}
            <OpenRow title={t("read")} meta={t("readHint")}>
              <StatementText content={edition.content} />
            </OpenRow>
          </OpenRows>
        </TintBox>
      ) : null}
      {official ? (
        <p className="text-muted-foreground text-sm">
          {t.rich("official", {
            published: formatDate(official.published_on),
            read: formatDate(official.read_on),
            a: (words) => (
              <Link
                href={official.source}
                className="text-accent-text font-semibold underline underline-offset-4"
              >
                {words}
              </Link>
            ),
          })}
        </p>
      ) : null}
    </div>
  );
}
