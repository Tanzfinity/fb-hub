import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { ListRow } from "@/components/ui/list-row";
import { ActionRow, BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import type { HelpLine } from "@/modules/hr/listening/shared";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.listening.wellBeing");
  return { title: t("title") };
}

/**
 * Where to find help (drawing 5): what the business typed in HR set-up, 999 and Speak up. No advice.
 * The app keeps no record of who opens it: the read is a stable function, and nothing here counts.
 */
export default async function WellBeingPage({ params }: PageProps<"/app/[orgSlug]/me/well-being">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "hr_pay");
  const t = await getTranslations("hr.listening.wellBeing");
  const slug = ws.organisation.slug;
  const supabase = await createClient();
  const { data } = await loaded(supabase.rpc("hr_well_being", { p_org: ws.organisation.id }));
  const page = data as unknown as { on: boolean; help_lines: HelpLine[]; speak_up: boolean };
  return (
    <div className="flex w-full max-w-2xl flex-col gap-5">
      <PageHeader
        back={{ href: `/app/${slug}/me`, label: t("back") }}
        title={t("title")}
        description={t("description")}
      />
      <TintBox heading="h2" tone="mauve" title={t("talk")}>
        <div className="divide-border border-border divide-y border-t">
          <ActionRow title={t("danger")} meta={t("dangerHint")}>
            <Button asChild>
              <a href="tel:999">{t("call", { name: "999" })}</a>
            </Button>
          </ActionRow>
          {page.on
            ? page.help_lines.map((l) => (
                <ActionRow
                  key={l.name}
                  title={l.name}
                  meta={[l.phone, l.web.replace(/^https:\/\//, "")].filter(Boolean).join(" · ")}
                >
                  <div className="flex flex-wrap gap-3">
                    {l.phone ? (
                      <Button asChild variant="secondary">
                        <a href={`tel:${l.phone.replace(/[^\d+]/g, "")}`}>
                          <span>
                            {t("callShort")}
                            <span className="sr-only"> {l.name}</span>
                          </span>
                        </a>
                      </Button>
                    ) : null}
                    {l.web ? (
                      <Button asChild variant="secondary">
                        <a href={l.web} target="_blank" rel="noopener noreferrer">
                          <span>
                            {t("website")}
                            <span className="sr-only">
                              , {l.name}, {t("newTab")}
                            </span>
                          </span>
                        </a>
                      </Button>
                    ) : null}
                  </div>
                </ActionRow>
              ))
            : null}
          {page.speak_up ? (
            <ListRow
              href={`/app/${slug}/me/speak-up`}
              linkProps={{ prefetch: false }}
              title={t("speakUp")}
              meta={t("speakUpHint")}
              word={t("open")}
              fullTitle
            />
          ) : null}
        </div>
        <BoxBody className="text-muted-foreground text-sm">
          <p>{t("whose", { name: ws.organisation.name })}</p>
          <p>{t("noTrace")}</p>
        </BoxBody>
      </TintBox>
      {page.on && !page.help_lines.length ? (
        <EmptyState title={t("none")} body={t("noneHint")} />
      ) : null}
    </div>
  );
}
