import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import {
  ArrowLeft,
  ChevronRight,
  Clock,
  Lightbulb,
  Monitor,
  Play,
  Smartphone,
  Users,
} from "lucide-react";
import { AnnotatedShot, MarkerBadge } from "@/components/help/annotated-shot";
import { Button } from "@/components/ui/button";
import { getGuide, getShot, helpGuides } from "@/help/guides";

export function generateStaticParams() {
  return helpGuides.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({ params }: PageProps<"/help/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const guide = getGuide(slug);
  if (!guide) return {};
  const t = await getTranslations(`help.guides.${slug}`);
  return { title: t("title"), description: t("summary") };
}

export default async function HelpGuidePage({ params }: PageProps<"/help/[slug]">) {
  const { slug } = await params;
  const guide = getGuide(slug);
  if (!guide) notFound();

  const t = await getTranslations("help");
  const g = (key: string) => `guides.${slug}.${key}`;
  const DeviceIcon = guide.device === "phone" ? Smartphone : Monitor;
  const rich = {
    b: (chunks: React.ReactNode) => <strong className="font-semibold">{chunks}</strong>,
    m: (chunks: React.ReactNode) => (
      <MarkerBadge
        n={Number(chunks?.toString())}
        className="mx-0.5 size-5 align-[-0.2em] text-[11px]"
      />
    ),
  };
  const related = guide.related.map(getGuide).filter((r) => r !== undefined);

  return (
    <main id="main" className="mx-auto w-full max-w-6xl px-4 pt-8 pb-16 sm:px-8">
      <nav
        aria-label="Breadcrumb"
        className="text-muted-foreground flex flex-wrap items-center gap-1 text-sm"
      >
        <Link href="/help" className="hover:text-foreground inline-flex items-center gap-1">
          <ArrowLeft className="size-4" aria-hidden />
          {t("guide.back")}
        </Link>
        <ChevronRight className="size-4" aria-hidden />
        <span>{t(`sections.${guide.section}.title`)}</span>
      </nav>

      <header className="mt-4 max-w-3xl">
        <h1 className="text-3xl font-bold tracking-tight">{t(g("title"))}</h1>
        <p className="text-muted-foreground mt-2 text-lg">{t(g("summary"))}</p>
        <ul className="text-muted-foreground mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <li className="inline-flex items-center gap-1.5">
            <Users className="size-4" aria-hidden />
            {t(`audience.${guide.audience}`)}
          </li>
          <li className="inline-flex items-center gap-1.5">
            <DeviceIcon className="size-4" aria-hidden />
            {t(`device.${guide.device}`)}
          </li>
          <li className="inline-flex items-center gap-1.5">
            <Clock className="size-4" aria-hidden />
            {t("minutes", { n: guide.minutes })}
          </li>
        </ul>
      </header>

      <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_15rem]">
        <div className="min-w-0">
          <p className="border-border bg-surface text-muted-foreground mb-8 flex items-center gap-2 rounded-md border px-4 py-3 text-sm">
            <MarkerBadge n={1} />
            {t("guide.markersNote")}
          </p>
          <ol className="flex flex-col gap-14">
            {guide.steps.map((step, i) => {
              const tip = t.has(g(`steps.${step.key}.tip`)) ? t(g(`steps.${step.key}.tip`)) : null;
              const detail = step.guide ? getGuide(step.guide) : undefined;
              return (
                <li key={step.key} id={step.key} className="scroll-mt-6">
                  <div
                    className={
                      guide.device === "phone"
                        ? "grid items-start gap-6 md:grid-cols-[1fr_300px]"
                        : ""
                    }
                  >
                    <div>
                      <p className="text-accent-text text-xs font-semibold tracking-wider uppercase">
                        {t("guide.step", { n: i + 1 })}
                      </p>
                      <h2 className="mt-1 text-xl font-semibold">
                        {t(g(`steps.${step.key}.title`))}
                      </h2>
                      <p className="mt-3 max-w-2xl leading-7">
                        {t.rich(g(`steps.${step.key}.body`), rich)}
                      </p>
                      {tip ? (
                        <p className="bg-info/8 border-info/30 mt-4 flex max-w-2xl gap-2 rounded-md border px-4 py-3 text-sm">
                          <Lightbulb className="text-info mt-0.5 size-4 shrink-0" aria-hidden />
                          <span>
                            <strong className="font-semibold">{t("guide.tip")}:</strong> {tip}
                          </span>
                        </p>
                      ) : null}
                      {detail ? (
                        <p className="mt-3 max-w-2xl">
                          <Link
                            href={`/help/${detail.slug}`}
                            className="text-accent-text font-semibold underline underline-offset-2"
                          >
                            {t("guide.detail", { title: t(`guides.${detail.slug}.title`) })}
                          </Link>
                        </p>
                      ) : null}
                    </div>
                    {step.shot ? (
                      <div className={guide.device === "phone" ? "" : "mt-5"}>
                        <AnnotatedShot
                          shot={getShot(step.shot)}
                          alt={t(g(`steps.${step.key}.alt`))}
                          enlargeLabel={t("guide.enlarge")}
                        />
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>

        <aside className="hidden lg:block">
          <div className="sticky top-6 flex flex-col gap-6">
            <nav aria-label={t("guide.onThisPage")}>
              <p className="text-sm font-semibold">{t("guide.onThisPage")}</p>
              <ol className="border-border mt-2 flex flex-col gap-1 border-l text-sm">
                {guide.steps.map((step, i) => (
                  <li key={step.key}>
                    <a
                      href={`#${step.key}`}
                      className="text-muted-foreground hover:text-foreground hover:border-accent -ml-px block border-l border-transparent py-1 pl-3"
                    >
                      {i + 1}. {t(g(`steps.${step.key}.title`))}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          </div>
        </aside>
      </div>

      <section className="border-border bg-surface mt-14 flex flex-col items-start gap-3 rounded-lg border p-6 sm:flex-row sm:items-center">
        <div className="flex-1">
          <h2 className="font-semibold">{t("guide.tryDemo")}</h2>
          <p className="text-muted-foreground text-sm">{t("guide.tryDemoText")}</p>
        </div>
        <Button asChild variant="primary">
          <Link href="/demo?start=1">
            <Play aria-hidden />
            {t("guide.tryDemo")}
          </Link>
        </Button>
      </section>

      {related.length > 0 ? (
        <section className="mt-10">
          <h2 className="text-[17px] font-semibold">{t("guide.related")}</h2>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {related.map((r) => (
              <li key={r.slug}>
                <Link
                  href={`/help/${r.slug}`}
                  className="border-border bg-surface hover:border-accent flex h-full items-center gap-3 rounded-lg border p-4"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{t(`guides.${r.slug}.title`)}</span>
                    <span className="text-muted-foreground block text-sm">
                      {t(`guides.${r.slug}.summary`)}
                    </span>
                  </span>
                  <ChevronRight className="text-muted-foreground size-5" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
