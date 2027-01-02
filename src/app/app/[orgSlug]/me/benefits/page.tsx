import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { ActionRow, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import type { MyBenefit } from "@/modules/hr/benefits";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.benefits.my");
  return { title: t("title") };
}

/** What the employer offers, and what this person joined. */
export default async function MyBenefitsPage({ params }: PageProps<"/app/[orgSlug]/me/benefits">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "hr_pay");
  const t = await getTranslations("hr.benefits");
  const tl = await getTranslations("hr.letters.my");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hr_my_benefits", { p_org: ws.organisation.id });
  const list = (data ?? []) as unknown as MyBenefit[];
  return (
    <div className="flex w-full max-w-4xl flex-col gap-6">
      <PageHeader
        title={t("my.title")}
        description={t("my.description")}
        back={{ href: `/app/${ws.organisation.slug}/me`, label: tl("me") }}
      />
      {error ? (
        <Alert tone="danger">{t("failed")}</Alert>
      ) : (
        <>
          <TintBox heading="h2" tone="peach" title={t("list")} count={list.length}>
            {list.length ? (
              <OpenRows>
                {list.map((b) =>
                  !b.mine && !b.about && !b.provider && !b.who_for && !b.link ? (
                    <ActionRow
                      key={b.id}
                      phoneFit
                      title={b.name}
                      meta={t(`kinds.${b.kind}`)}
                      word={t("my.notJoined")}
                    />
                  ) : (
                    <OpenRow
                      key={b.id}
                      phoneFit
                      title={b.name}
                      meta={t(`kinds.${b.kind}`)}
                      word={b.mine ? t(`states.${b.mine.state}`) : t("my.notJoined")}
                    >
                      <div className="flex flex-col gap-3">
                        {b.mine ? (
                          <p>
                            {[
                              t("since", {
                                state: t(`states.${b.mine.state}`),
                                date: formatDate(b.mine.on_date),
                              }),
                              b.mine.shares ? t("sharesN", { n: b.mine.shares }) : "",
                              b.mine.amount_pence
                                ? t(b.mine.amount_every === "year" ? "perYear" : "perMonth", {
                                    amount: formatPence(b.mine.amount_pence),
                                  })
                                : "",
                              b.mine.note ?? "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        ) : null}
                        {b.about ? (
                          <p className="break-words whitespace-pre-line">{b.about}</p>
                        ) : null}
                        {b.provider ? (
                          <p>
                            {t("provider")}: {b.provider}
                          </p>
                        ) : null}
                        {b.who_for ? (
                          <p>
                            {t("whoFor")}: {b.who_for}
                          </p>
                        ) : null}
                        {b.link?.startsWith("https://") ? (
                          <a
                            href={b.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-accent-text inline-flex min-h-11 items-center self-start font-semibold hover:underline"
                          >
                            {t("my.more")}
                          </a>
                        ) : null}
                      </div>
                    </OpenRow>
                  ),
                )}
              </OpenRows>
            ) : (
              <EmptyState title={t("my.none")} />
            )}
          </TintBox>
          {list.length ? (
            <p className="text-muted-foreground">
              {t(can(ws, "hr.view") ? "my.askYou" : "my.ask")}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
