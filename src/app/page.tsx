import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { CalendarCheck2, ClipboardCheck, GraduationCap, ShieldCheck, Users } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

export default async function HomePage() {
  const t = await getTranslations("marketing");
  const questions = [
    { icon: CalendarCheck2, text: t("questions.q1") },
    { icon: Users, text: t("questions.q2") },
    { icon: GraduationCap, text: t("questions.q3") },
    { icon: ClipboardCheck, text: t("questions.q4") },
    { icon: ShieldCheck, text: t("questions.q5") },
  ];

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="mx-auto flex h-20 w-full max-w-6xl items-center justify-between px-4 sm:px-8">
        <Logo />
        <nav className="flex items-center gap-2" aria-label="Account">
          <Button asChild variant="ghost" size="sm">
            <Link href="/sign-in">{t("nav.signIn")}</Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/sign-up">{t("nav.getStarted")}</Link>
          </Button>
        </nav>
      </header>

      <main id="main" className="flex-1">
        <section className="mx-auto flex w-full max-w-6xl flex-col items-start gap-6 px-4 pt-12 pb-20 sm:px-8 sm:pt-20 sm:pb-28">
          <p className="bg-accent/15 rounded-full px-3 py-1 text-sm font-medium">
            {t("hero.eyebrow")}
          </p>
          <h1 className="font-display max-w-3xl text-5xl leading-[1.05] font-semibold tracking-tight sm:text-6xl">
            {t("hero.title")}
          </h1>
          <p className="text-muted-foreground max-w-2xl text-lg">{t("hero.subtitle")}</p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button asChild size="lg">
              <Link href="/sign-up">{t("hero.primaryCta")}</Link>
            </Button>
            <Button asChild size="lg" variant="secondary">
              <Link href="/sign-in">{t("hero.secondaryCta")}</Link>
            </Button>
          </div>
        </section>

        <section className="border-border bg-surface border-y">
          <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-8 sm:py-20">
            <h2 className="font-display text-3xl font-semibold tracking-tight">
              {t("questions.title")}
            </h2>
            <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {questions.map(({ icon: Icon, text }, i) => (
                <li
                  key={text}
                  className="border-border bg-background flex flex-col gap-4 rounded-lg border p-5"
                >
                  <div className="flex items-center justify-between">
                    <Icon className="text-primary size-6" aria-hidden />
                    <span className="font-display text-muted-foreground text-sm">0{i + 1}</span>
                  </div>
                  <p className="font-medium">{text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-8 sm:py-20">
          <h2 className="font-display text-3xl font-semibold tracking-tight">
            {t("audiences.title")}
          </h2>
          <p className="text-muted-foreground mt-4 max-w-2xl text-lg">{t("audiences.body")}</p>
        </section>
      </main>

      <footer className="border-border border-t">
        <div className="text-muted-foreground mx-auto flex w-full max-w-6xl flex-col gap-2 px-4 py-8 text-sm sm:px-8">
          <p>{t("disclaimer")}</p>
          <p>{t("footer", { year: new Date().getFullYear() })}</p>
        </div>
      </footer>
    </div>
  );
}
