import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import type { LetterState } from "@/modules/hr/letters/types";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.letters.my");
  return { title: t("title") };
}

type Mine = {
  id: string;
  state: LetterState;
  title: string;
  sent_at: string;
  signed_at: string | null;
};

/** The person's own letters, newest first, and the union statement they were given. */
export default async function MyLettersPage({ params }: PageProps<"/app/[orgSlug]/me/letters">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "hr_pay");
  const t = await getTranslations("hr.letters");
  const tc = await getTranslations("common");
  const slug = ws.organisation.slug;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hr_my_letters", { p_org: ws.organisation.id });
  const letters = (data ?? []) as unknown as Mine[];
  return (
    <div className="flex w-full max-w-4xl flex-col gap-6">
      <PageHeader
        title={t("my.title")}
        description={t("my.description")}
        back={{ href: `/app/${slug}/me`, label: t("my.me") }}
      />
      {error ? (
        <Alert tone="danger">{t("failed")}</Alert>
      ) : (
        <ListRows title={t("my.list")} count={letters.length}>
          {letters.length ? (
            letters.map((l) => (
              <ListRow
                key={l.id}
                href={`/app/${slug}/me/letters/${l.id}`}
                linkProps={{ prefetch: false }}
                title={l.title}
                meta={
                  l.signed_at
                    ? t("signedOn", { date: formatDate(l.signed_at) })
                    : t("sentOn", { date: formatDate(l.sent_at) })
                }
                status={
                  l.state === "sent"
                    ? { label: t("my.toSign"), tone: "warning" }
                    : l.state === "refused"
                      ? { label: t("states.refused"), tone: "neutral" }
                      : l.state === "replaced"
                        ? { label: t("states.replaced"), tone: "neutral" }
                        : undefined
                }
                word={tc("openRow")}
                fullTitle
                phoneFit
              />
            ))
          ) : (
            <EmptyState title={t("my.none")} />
          )}
        </ListRows>
      )}
      <ListRows title={t("my.rights")} tone="cream">
        <ListRow
          href={`/app/${slug}/me/union-statement`}
          linkProps={{ prefetch: false }}
          title={t("my.union")}
          meta={t("my.unionLine")}
          word={tc("openRow")}
          fullTitle
        />
      </ListRows>
    </div>
  );
}
