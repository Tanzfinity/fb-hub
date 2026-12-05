import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import {
  ChartColumn,
  ChevronRight,
  Clock,
  Compass,
  Building2,
  ListChecks,
  Monitor,
  Smartphone,
  ThermometerSnowflake,
  UserRound,
  Wrench,
  Users,
  type LucideIcon,
} from "lucide-react";
import { HelpSearch, type HelpSearchItem } from "@/components/help/help-search";
import { helpGuides, helpSections, type HelpSectionKey } from "@/help/guides";

const sectionIcons: Record<HelpSectionKey, LucideIcon> = {
  gettingStarted: Compass,
  setup: Building2,
  everyday: ListChecks,
  rotaTime: Clock,
  people: Users,
  foodSafety: ThermometerSnowflake,
  reports: ChartColumn,
  modules: Wrench,
  staff: UserRound,
};

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("help.meta");
  return { title: t("title"), description: t("description") };
}

const plain = (s: string) => s.replace(/<[^>]+>/g, "");

export default async function HelpPage() {
  const t = await getTranslations("help");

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
      .join(" "),
  }));

  return (
    <main id="main" className="pb-16">
      <HelpSearch
        items={items}
        intro={
          <>
            <p className="text-accent-text text-xs font-semibold tracking-wider uppercase">
              {t("eyebrow")}
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">{t("title")}</h1>
            <p className="text-muted-foreground mx-auto mt-3 max-w-2xl">{t("intro")}</p>
          </>
        }
      >
        <div className="mx-auto mt-10 grid w-full max-w-6xl gap-5 px-4 sm:px-8 md:grid-cols-2">
          {helpSections.map((key) => {
            const Icon = sectionIcons[key];
            const guides = helpGuides.filter((g) => g.section === key);
            return (
              <section
                key={key}
                aria-labelledby={`section-${key}`}
                className="border-border bg-surface flex flex-col rounded-lg border p-5 sm:p-6"
              >
                <div className="flex items-start gap-3">
                  <span className="bg-accent/12 text-accent-text flex size-10 shrink-0 items-center justify-center rounded-md">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <h2 id={`section-${key}`} className="text-[17px] font-semibold">
                      {t(`sections.${key}.title`)}
                    </h2>
                    <p className="text-muted-foreground text-sm">
                      {t(`sections.${key}.description`)}
                    </p>
                  </div>
                </div>
                {guides.length === 0 ? (
                  <p className="text-muted-foreground mt-4 text-sm italic">{t("comingSoon")}</p>
                ) : (
                  <ul className="mt-4 flex flex-col gap-1">
                    {guides.map((g) => {
                      const DeviceIcon = g.device === "phone" ? Smartphone : Monitor;
                      return (
                        <li key={g.slug}>
                          <Link
                            href={`/help/${g.slug}`}
                            className="hover:bg-surface-muted -mx-2 flex items-center gap-3 rounded-md px-2 py-2.5"
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block font-medium">
                                {t(`guides.${g.slug}.title`)}
                              </span>
                              <span className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                                <span>{t(`audience.${g.audience}`)}</span>
                                <span className="inline-flex items-center gap-1">
                                  <DeviceIcon className="size-3.5" aria-hidden />
                                  {t(`device.${g.device}`)}
                                </span>
                                <span>{t("minutes", { n: g.minutes })}</span>
                              </span>
                            </span>
                            <ChevronRight className="text-muted-foreground size-5" aria-hidden />
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      </HelpSearch>
    </main>
  );
}
