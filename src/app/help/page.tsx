import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { HelpSearch, type HelpSearchItem } from "@/components/help/help-search";
import { helpGuides, helpSections } from "@/help/guides";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("help.meta");
  return { title: t("title"), description: t("description") };
}

const plain = (s: string) => s.replace(/<[^>]+>/g, "");

export default async function HelpPage() {
  const t = await getTranslations("help");

  // Words people used before a page or button got its present name.
  const words = t.raw("words") as Record<string, string>;

  const items: HelpSearchItem[] = helpGuides.map((g) => ({
    slug: g.slug,
    title: t(`guides.${g.slug}.title`),
    summary: t(`guides.${g.slug}.summary`),
    section: t(`sections.${g.section}.title`),
    text: g.steps
      .map(
        (s) =>
          `${t(`guides.${g.slug}.steps.${s.key}.title`)} ${plain(t.raw(`guides.${g.slug}.steps.${s.key}.body`) as string)}`,
      )
      .concat(words[g.slug] ?? "")
      .join(" "),
  }));

  return (
    <main id="main" className="pb-16">
      <HelpSearch
        items={items}
        intro={
          <>
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{t("title")}</h1>
            <p className="text-muted-foreground mx-auto mt-3 max-w-2xl">{t("intro")}</p>
          </>
        }
      >
        {/* One list: each topic is a part of it, its guides one line each. */}
        <div className="mx-auto mt-10 w-full max-w-6xl px-4 sm:px-8">
          <div className="border-border bg-surface divide-border divide-y overflow-hidden rounded-lg border">
            {helpSections.map((key) => {
              const guides = helpGuides.filter((g) => g.section === key);
              return (
                <section key={key} aria-labelledby={`section-${key}`}>
                  <div className="bg-surface-muted px-5 py-3">
                    <h2 id={`section-${key}`} className="text-[17px] font-bold">
                      {t(`sections.${key}.title`)}
                    </h2>
                    <p className="text-muted-foreground text-sm">
                      {t(`sections.${key}.description`)}
                    </p>
                  </div>
                  {guides.length === 0 ? (
                    <p className="text-muted-foreground px-5 py-4 text-sm">{t("comingSoon")}</p>
                  ) : (
                    <ul className="divide-border border-border divide-y border-t">
                      {guides.map((g) => (
                        <li key={g.slug}>
                          <Link
                            href={`/help/${g.slug}`}
                            className="hover:bg-surface-muted flex min-h-14 flex-wrap items-center justify-between gap-x-6 px-5 py-2.5 focus-visible:outline-offset-[-3px]"
                          >
                            <span className="font-semibold">{t(`guides.${g.slug}.title`)}</span>
                            <span className="text-muted-foreground text-sm">
                              {[
                                t(`audience.${g.audience}`),
                                t(`device.${g.device}`),
                                t("minutes", { n: g.minutes }),
                              ].join(" · ")}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      </HelpSearch>
    </main>
  );
}
