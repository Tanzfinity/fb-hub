import Image from "next/image";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import {
  ArrowRight,
  BellRing,
  BookOpenCheck,
  CalendarDays,
  ChartColumn,
  Clock,
  ClipboardCheck,
  ClipboardList,
  KeyRound,
  ListChecks,
  Megaphone,
  MessagesSquare,
  MonitorSmartphone,
  Package,
  PartyPopper,
  Play,
  Plug,
  ShieldCheck,
  Sparkles,
  SprayCan,
  Thermometer,
  TriangleAlert,
  Users,
  Wallet,
  Wheat,
  WifiOff,
  Wrench,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { CompanyDetails } from "@/components/legal/company-details";
import desktopShot from "../../public/marketing/app-desktop.png";
import phoneShot from "../../public/marketing/app-mobile.png";
import reportShot from "../../public/marketing/app-mobile-report.png";
import temperaturesShot from "../../public/marketing/app-mobile-temperatures.png";
import overviewShot from "../../public/marketing/app-overview.png";

/** Legal pages linked from the landing page footer (Phase 8E). */
const footerLinks: [string, string][] = [
  ["terms", "/legal/terms-of-service"],
  ["website", "/legal/website-terms-of-use"],
  ["privacy", "/legal/privacy-notice"],
  ["cookies", "/legal/cookie-notice"],
  ["acceptableUse", "/legal/acceptable-use-policy"],
  ["dpa", "/legal/data-processing-agreement"],
  ["subProcessors", "/legal/sub-processors"],
  ["ai", "/legal/ai-assistant-notice"],
  ["accessibility", "/legal/accessibility-statement"],
  ["complaints", "/legal/complaints"],
  ["all", "/legal"],
];

/** A laptop outline around a real screenshot of the app. */
function Laptop({ alt }: { alt: string }) {
  return (
    <div className="w-full">
      <div className="rounded-t-xl border-[10px] border-b-0 border-[#0b1420] bg-[#0b1420] shadow-lg">
        <Image
          src={desktopShot}
          alt={alt}
          sizes="(min-width: 1024px) 720px, 92vw"
          priority
          className="block h-auto w-full rounded-t-sm"
        />
      </div>
      <div className="relative mx-[-4%] h-3 rounded-b-xl bg-[#c9d2dd] shadow-md">
        <div className="absolute top-0 left-1/2 h-1.5 w-24 -translate-x-1/2 rounded-b-md bg-[#aab5c3]" />
      </div>
    </div>
  );
}

/** A phone outline around a real screenshot of the app. */
function Phone({
  src,
  alt,
  className,
}: {
  src: typeof phoneShot;
  alt: string;
  className?: string;
}) {
  return (
    <div
      className={`rounded-[2.2rem] border-[7px] border-[#0b1420] bg-[#0b1420] shadow-lg ${className ?? ""}`}
    >
      <Image
        src={src}
        alt={alt}
        sizes="240px"
        className="block aspect-[390/760] h-auto w-full rounded-[1.7rem] object-cover object-top"
      />
    </div>
  );
}

export default async function HomePage() {
  const t = await getTranslations("marketing");
  const tl = await getTranslations("legal");

  const facts = [
    { icon: MonitorSmartphone, text: t("facts.devices") },
    { icon: WifiOff, text: t("facts.offline") },
    { icon: ShieldCheck, text: t("facts.private") },
  ];
  const modules = [
    { icon: ClipboardCheck, key: "checklists" },
    { icon: Thermometer, key: "temperatures" },
    { icon: ListChecks, key: "tasks" },
    { icon: TriangleAlert, key: "issues" },
    { icon: Megaphone, key: "briefings" },
    { icon: BellRing, key: "alerts" },
    { icon: MessagesSquare, key: "handovers" },
    { icon: BookOpenCheck, key: "procedures" },
    { icon: Users, key: "team" },
    { icon: CalendarDays, key: "rota" },
    { icon: Clock, key: "time" },
    { icon: Wallet, key: "pay" },
    { icon: Wheat, key: "allergens" },
    { icon: SprayCan, key: "foodSafety" },
    { icon: Wrench, key: "maintenance" },
    { icon: ClipboardList, key: "audits" },
    { icon: Package, key: "stock" },
    { icon: PartyPopper, key: "events" },
    { icon: Sparkles, key: "assistant" },
    { icon: ChartColumn, key: "reports" },
  ] as const;
  const steps = ["demo", "request", "setup"] as const;

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <div className="bg-ink text-ink-foreground relative overflow-hidden">
        <div
          className="pointer-events-none absolute -top-40 -right-40 size-[36rem] rounded-full bg-[radial-gradient(circle,rgb(28_155_145/0.28),transparent_65%)]"
          aria-hidden
        />
        <header className="relative mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-5 sm:px-8">
          <Logo />
          <nav aria-label={t("nav.label")} className="flex items-center gap-2">
            <Button asChild variant="inverse" size="sm" className="border-transparent">
              <Link href="/sign-in">{t("nav.signIn")}</Link>
            </Button>
            <Button asChild variant="accent" size="sm">
              <Link href="/demo?start=1">{t("nav.demo")}</Link>
            </Button>
          </nav>
        </header>

        <section className="relative mx-auto grid w-full max-w-6xl items-center gap-12 px-4 pt-8 pb-20 sm:px-8 sm:pt-14 lg:grid-cols-[0.9fr_1.1fr] lg:pb-28">
          <div className="flex flex-col gap-6">
            <p className="eyebrow text-accent">{t("hero.eyebrow")}</p>
            <h1 className="text-4xl leading-tight font-bold tracking-tight sm:text-5xl lg:text-[3.4rem]">
              {t("hero.title")}
            </h1>
            <p className="text-ink-foreground/80 max-w-xl text-lg">{t("hero.subtitle")}</p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg" variant="accent">
                <Link href="/demo?start=1">
                  <Play aria-hidden />
                  {t("hero.demo")}
                </Link>
              </Button>
              <Button asChild size="lg" variant="inverse">
                <Link href="/request-access">{t("hero.request")}</Link>
              </Button>
            </div>
            <p className="text-ink-muted text-sm">{t("hero.note")}</p>
          </div>

          <div className="relative pb-10 sm:pb-16">
            <Laptop alt={t("shots.desktop")} />
            <Phone
              src={phoneShot}
              alt={t("shots.phone")}
              className="absolute right-[-2%] bottom-0 w-[34%] max-w-[230px] sm:right-[-4%]"
            />
          </div>
        </section>
      </div>

      <main id="main" className="flex-1">
        <section className="border-border bg-surface border-b">
          <ul className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-8 sm:grid-cols-3 sm:px-8">
            {facts.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-3">
                <span className="bg-accent/12 text-accent-text flex size-10 shrink-0 items-center justify-center rounded-md">
                  <Icon className="size-5" aria-hidden />
                </span>
                <span className="text-sm font-medium">{text}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="mx-auto grid w-full max-w-6xl items-center gap-12 px-4 py-16 sm:px-8 sm:py-24 lg:grid-cols-2">
          <div className="flex flex-col gap-4">
            <p className="eyebrow">{t("managers.eyebrow")}</p>
            <h2 className="text-3xl font-bold sm:text-4xl">{t("managers.title")}</h2>
            <p className="text-muted-foreground text-lg">{t("managers.body")}</p>
            <ul className="mt-2 flex flex-col gap-3">
              {(["one", "two", "three"] as const).map((k) => (
                <li key={k} className="flex gap-3">
                  <ArrowRight className="text-accent-text mt-1 size-4 shrink-0" aria-hidden />
                  <span>{t(`managers.points.${k}`)}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="border-border bg-surface overflow-hidden rounded-lg border shadow-lg">
            <Image
              src={overviewShot}
              alt={t("shots.overview")}
              sizes="(min-width: 1024px) 560px, 92vw"
              className="h-auto w-full"
            />
          </div>
        </section>

        <section className="bg-surface border-border border-y">
          <div className="mx-auto grid w-full max-w-6xl items-center gap-12 px-4 py-16 sm:px-8 sm:py-24 lg:grid-cols-[0.8fr_1.2fr]">
            <div className="flex items-start justify-center gap-6">
              <Phone src={reportShot} alt={t("shots.report")} className="w-[46%] max-w-[230px]" />
              <Phone
                src={temperaturesShot}
                alt={t("shots.temperatures")}
                className="mt-12 w-[46%] max-w-[230px]"
              />
            </div>
            <div className="flex flex-col gap-4">
              <p className="eyebrow">{t("team.eyebrow")}</p>
              <h2 className="text-3xl font-bold sm:text-4xl">{t("team.title")}</h2>
              <p className="text-muted-foreground text-lg">{t("team.body")}</p>
              <ul className="mt-2 flex flex-col gap-3">
                {(["one", "two", "three"] as const).map((k) => (
                  <li key={k} className="flex gap-3">
                    <ArrowRight className="text-accent-text mt-1 size-4 shrink-0" aria-hidden />
                    <span>{t(`team.points.${k}`)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-8 sm:py-24">
          <p className="eyebrow">{t("modules.eyebrow")}</p>
          <h2 className="mt-3 max-w-2xl text-3xl font-bold sm:text-4xl">{t("modules.title")}</h2>
          <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {modules.map(({ icon: Icon, key }) => (
              <li
                key={key}
                className="border-border bg-surface flex flex-col gap-2 rounded-lg border p-5"
              >
                <Icon className="text-accent-text size-6" aria-hidden />
                <h3 className="text-lg font-semibold">{t(`modules.items.${key}.title`)}</h3>
                <p className="text-muted-foreground text-sm">{t(`modules.items.${key}.body`)}</p>
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground mt-6 text-sm">{t("modules.next")}</p>
          <div className="border-border bg-surface mt-10 flex flex-col items-start gap-4 rounded-lg border p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-4">
              <span className="bg-accent/12 text-accent-text flex size-10 shrink-0 items-center justify-center rounded-md">
                <Plug className="size-5" aria-hidden />
              </span>
              <div>
                <h3 className="text-lg font-semibold">{t("integrations.title")}</h3>
                <p className="text-muted-foreground mt-1 text-sm">{t("integrations.body")}</p>
              </div>
            </div>
            <Button asChild size="lg" variant="primary" className="shrink-0">
              <Link href="/integrations">
                {t("integrations.button")}
                <ArrowRight aria-hidden />
              </Link>
            </Button>
          </div>
        </section>

        <section className="bg-surface border-border border-y">
          <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-8 sm:py-20">
            <p className="eyebrow">{t("access.eyebrow")}</p>
            <h2 className="mt-3 text-3xl font-bold sm:text-4xl">{t("access.title")}</h2>
            <ol className="mt-10 grid gap-6 md:grid-cols-3">
              {steps.map((k, i) => (
                <li key={k} className="flex gap-4">
                  <span className="bg-ink text-ink-foreground flex size-10 shrink-0 items-center justify-center rounded-md font-bold">
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="font-semibold">{t(`access.steps.${k}.title`)}</h3>
                    <p className="text-muted-foreground mt-1 text-sm">
                      {t(`access.steps.${k}.body`)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-8 sm:py-20">
          <div className="bg-ink text-ink-foreground flex flex-col items-start gap-6 rounded-xl p-8 sm:p-12 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-col gap-3">
              <KeyRound className="text-accent size-8" aria-hidden />
              <h2 className="max-w-xl text-3xl font-bold">{t("cta.title")}</h2>
              <p className="text-ink-foreground/80 max-w-xl text-lg">{t("cta.body")}</p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button asChild variant="accent" size="lg">
                <Link href="/demo?start=1">
                  <Play aria-hidden />
                  {t("hero.demo")}
                </Link>
              </Button>
              <Button asChild variant="inverse" size="lg">
                <Link href="/request-access">{t("hero.request")}</Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-ink text-ink-muted">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8 text-sm sm:px-8">
          <nav aria-label={tl("footerNav")}>
            <ul className="flex flex-wrap gap-x-5 gap-y-2">
              {footerLinks.map(([key, href]) => (
                <li key={key}>
                  <Link
                    href={href}
                    className="hover:text-ink-foreground underline-offset-2 hover:underline"
                  >
                    {tl(`footerLinks.${key}`)}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <p>{t("disclaimer")}</p>
          <CompanyDetails className="flex flex-col gap-1" />
          <p>{t("footer", { year: new Date().getFullYear() })}</p>
        </div>
      </footer>
    </div>
  );
}
