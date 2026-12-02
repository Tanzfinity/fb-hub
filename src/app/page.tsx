import Link from "next/link";
import { getTranslations } from "next-intl/server";
import {
  AlertTriangle,
  ArrowRight,
  CalendarCheck2,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  GraduationCap,
  ShieldCheck,
  Users,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Ribbon, Wave } from "@/components/brand/decor";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/feedback";

export default async function HomePage() {
  const t = await getTranslations("marketing");
  const questions = [
    { icon: CalendarCheck2, text: t("questions.q1") },
    { icon: Users, text: t("questions.q2") },
    { icon: GraduationCap, text: t("questions.q3") },
    { icon: ClipboardCheck, text: t("questions.q4") },
    { icon: ShieldCheck, text: t("questions.q5") },
  ];
  const modules = t.raw("modules.items") as string[];

  return (
    <div className="flex min-h-full flex-1 flex-col">
      {/* Dark hero */}
      <div className="bg-ink text-ink-foreground relative overflow-hidden">
        <Ribbon className="top-0 right-0 hidden h-full w-[46%] opacity-90 lg:block" />
        <header className="relative mx-auto flex h-20 w-full max-w-6xl items-center justify-between px-4 sm:px-8">
          <Logo />
          <nav className="flex items-center gap-2" aria-label="Account">
            <Button asChild variant="inverse" size="sm" className="border-transparent">
              <Link href="/sign-in">{t("nav.signIn")}</Link>
            </Button>
            <Button asChild variant="accent" size="sm">
              <Link href="/sign-up">{t("nav.getStarted")}</Link>
            </Button>
          </nav>
        </header>

        <section className="relative mx-auto grid w-full max-w-6xl items-center gap-12 px-4 pt-10 pb-16 sm:px-8 sm:pt-16 lg:grid-cols-[1.1fr_1fr] lg:pb-24">
          <div className="flex min-w-0 flex-col items-start gap-6">
            <p className="eyebrow text-accent">{t("hero.eyebrow")}</p>
            <h1 className="text-[2.75rem] leading-[1.04] sm:text-6xl lg:text-7xl">
              <span className="font-light">{t("hero.titleLight")}</span>{" "}
              <span className="font-extrabold">
                {t("hero.titleBoldBefore")}{" "}
                <span className="accent-word text-accent">{t("hero.titleAccent")}</span>{" "}
                {t("hero.titleBoldAfter")}
              </span>
            </h1>
            <p className="text-ink-foreground/75 max-w-xl text-lg">{t("hero.subtitle")}</p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg" variant="accent">
                <Link href="/sign-up">
                  {t("hero.primaryCta")}
                  <ArrowRight aria-hidden />
                </Link>
              </Button>
              <Button asChild size="lg" variant="inverse">
                <Link href="/sign-in">{t("hero.secondaryCta")}</Link>
              </Button>
            </div>
          </div>

          {/* Product preview built from real UI components (no stock imagery) */}
          <div className="relative min-w-0 lg:rotate-[-2deg]">
            <div className="bg-surface text-foreground rounded-xl p-5 shadow-lg sm:p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-display text-lg font-extrabold">{t("preview.title")}</p>
                  <p className="text-muted-foreground text-sm">{t("preview.subtitle")}</p>
                </div>
                <span className="bg-accent/20 flex size-10 items-center justify-center rounded-full">
                  <Clock className="size-5" aria-hidden />
                </span>
              </div>
              <ul className="mt-5 flex flex-col gap-3">
                <PreviewItem
                  icon={<AlertTriangle className="text-danger size-5" aria-hidden />}
                  title={t("preview.item1")}
                  meta={t("preview.item1Meta")}
                  badge={<Badge tone="danger">{t("preview.overdue")}</Badge>}
                  accent="border-l-danger"
                />
                <PreviewItem
                  icon={<ShieldCheck className="text-warning size-5" aria-hidden />}
                  title={t("preview.item2")}
                  meta={t("preview.item2Meta")}
                  badge={<Badge tone="warning">{t("preview.pending")}</Badge>}
                  accent="border-l-warning"
                />
                <PreviewItem
                  icon={<CheckCircle2 className="text-success size-5" aria-hidden />}
                  title={t("preview.item3")}
                  meta={t("preview.item3Meta")}
                  badge={<Badge tone="success">{t("preview.done")}</Badge>}
                  accent="border-l-success"
                />
              </ul>
            </div>
          </div>
        </section>
        <Wave className="relative" />
      </div>

      <main id="main" className="flex-1">
        <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-8 sm:py-20">
          <p className="eyebrow">F&amp;B Hub</p>
          <h2 className="mt-3 text-4xl">
            <span className="font-light">Built around</span>{" "}
            <span className="font-extrabold">five questions</span>
          </h2>
          <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {questions.map(({ icon: Icon, text }, i) => (
              <li
                key={text}
                className="border-border bg-surface flex flex-col gap-5 rounded-lg border p-5 shadow-md"
              >
                <div className="flex items-center justify-between">
                  <span className="bg-primary/10 flex size-11 items-center justify-center rounded-full">
                    <Icon className="text-primary size-5" aria-hidden />
                  </span>
                  <span className="font-display text-muted-foreground text-sm font-extrabold">
                    0{i + 1}
                  </span>
                </div>
                <p className="font-display text-lg leading-snug font-semibold">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="bg-surface border-border border-y">
          <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-8 sm:py-20">
            <p className="eyebrow">{t("modules.eyebrow")}</p>
            <h2 className="mt-3 text-4xl font-extrabold">{t("modules.title")}</h2>
            <p className="text-muted-foreground mt-4 max-w-2xl text-lg">{t("audiences.body")}</p>
            <ul className="mt-10 flex flex-wrap gap-3">
              {modules.map((m) => (
                <li
                  key={m}
                  className="border-foreground/15 font-display rounded-md border px-5 py-2.5 text-sm font-extrabold tracking-wide uppercase"
                >
                  {m}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-8 sm:py-20">
          <div className="bg-primary text-primary-foreground relative overflow-hidden rounded-xl px-6 py-12 sm:px-12">
            <Ribbon className="-top-10 -right-24 hidden h-[140%] w-80 opacity-80 sm:block" />
            <div className="relative flex flex-col items-start gap-5">
              <h2 className="max-w-xl text-3xl font-extrabold sm:text-4xl">{t("cta.title")}</h2>
              <p className="text-primary-foreground/80 text-lg">{t("cta.body")}</p>
              <Button asChild variant="accent" size="lg">
                <Link href="/sign-up">
                  {t("cta.button")}
                  <ArrowRight aria-hidden />
                </Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-ink text-ink-muted">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-10 text-sm sm:px-8">
          <Logo className="text-ink-foreground" />
          <p>{t("disclaimer")}</p>
          <p>{t("footer", { year: new Date().getFullYear() })}</p>
        </div>
      </footer>
    </div>
  );
}

function PreviewItem({
  icon,
  title,
  meta,
  badge,
  accent,
}: {
  icon: React.ReactNode;
  title: string;
  meta: string;
  badge: React.ReactNode;
  accent: string;
}) {
  return (
    <li
      className={`border-border bg-background flex items-center gap-3 rounded-md border border-l-4 p-3 ${accent}`}
    >
      {icon}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{title}</p>
        <p className="text-muted-foreground text-xs">{meta}</p>
      </div>
      {badge}
    </li>
  );
}
