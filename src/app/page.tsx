import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { CompanyDetails } from "@/components/legal/company-details";
import { Ai } from "@/components/marketing/lp/ai";
import { LandingAccessForm } from "@/components/marketing/lp/access-form";
import type { AppCardData } from "@/components/marketing/lp/app-card";
import { ChecksBand } from "@/components/marketing/lp/checks-band";
import type { LandingCopy } from "@/components/marketing/lp/copy";
import { DEPARTMENTS, DepartmentRow } from "@/components/marketing/lp/department-row";
import { FeatureCard } from "@/components/marketing/lp/feature-card";
import { Closing, Footer } from "@/components/marketing/lp/footer";
import { Functions } from "@/components/marketing/lp/functions";
import { Header } from "@/components/marketing/lp/header";
import { Hero } from "@/components/marketing/lp/hero";
import lp from "@/components/marketing/lp/lp.module.css";
import { MarketingSection } from "@/components/marketing/lp/marketing";
import { PhoneBand } from "@/components/marketing/lp/phone-band";
import { Platform } from "@/components/marketing/lp/platform";
import { Reveal } from "@/components/marketing/lp/reveal";
import { Slideshow } from "@/components/marketing/lp/slideshow";
import { AccessSection, TalkBand } from "@/components/marketing/lp/talk-band";
import { VenueBand } from "@/components/marketing/lp/venue-band";
import { cn } from "@/lib/utils";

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

type SlideKey = keyof LandingCopy["slides"]["items"];
type CardKey = keyof LandingCopy["cards"];

/** The six slideshow cards (LP9-C): photo cut-out and the two app cards over it. */
const SLIDES: { key: SlideKey; photo?: string; cards: CardKey[] }[] = [
  { key: "rota", photo: "/marketing/people/mgr.webp", cards: ["whoIn", "satRota"] },
  { key: "safety", photo: "/marketing/people/chefx.webp", cards: ["temps", "delivery"] },
  { key: "checks", photo: "/marketing/people/laptop.webp", cards: ["opening", "handover"] },
  { key: "approvals", photo: "/marketing/people/woman.webp", cards: ["waiting"] },
  { key: "allergens", cards: ["dish", "recipe"] },
  { key: "reports", cards: ["labour", "records"] },
];

const COPY_KEYS: (keyof LandingCopy)[] = [
  "header",
  "hero",
  "slides",
  "cards",
  "available",
  "request",
  "demo",
  "departments",
  "platform",
  "more",
  "functions",
  "phone",
  "ai",
  "access",
  "marketing",
  "venue",
  "checks",
  "talk",
  "closing",
  "footer",
];

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("landing");
  return { title: { absolute: t("meta.title") } };
}

export default async function HomePage() {
  const t = await getTranslations("landing");
  const tl = await getTranslations("legal");
  const copy = Object.fromEntries(COPY_KEYS.map((k) => [k, t.raw(k)])) as LandingCopy;
  const legal = footerLinks.map(
    ([key, href]) => [tl(`footerLinks.${key}`), href] as [string, string],
  );
  const [front, kitchen, bar, people, events] = DEPARTMENTS;

  return (
    <div className={lp.page}>
      <Header copy={copy.header} />
      <main id="main" className="flex-1">
        <Hero copy={copy.hero} cards={[copy.cards.opening, copy.cards.waiting2] as AppCardData[]} />

        <section id="features" aria-labelledby="features-title" className={lp.skyBand}>
          <div className={lp.wrap}>
            <h2 id="features-title" className={lp.title}>
              {copy.slides.title}
            </h2>
            <p className={lp.lead}>{copy.slides.body}</p>
            <Slideshow labels={copy.slides} titles={SLIDES.map((s) => copy.slides.items[s.key])}>
              {SLIDES.map((s, i) => (
                <FeatureCard
                  key={s.key}
                  title={copy.slides.items[s.key]}
                  photo={s.photo}
                  accent={i % 4}
                  cards={s.cards.map((c) => copy.cards[c] as AppCardData)}
                />
              ))}
            </Slideshow>
          </div>
        </section>

        <div className={cn(lp.whiteBand, lp.section)}>
          <div className={cn(lp.wrap, lp.intro)} data-reveal>
            <h2 className={lp.title}>{copy.departments.title}</h2>
            <p className={lp.lead}>{copy.departments.body}</p>
          </div>
          <DepartmentRow dept={front} reverse={false} copy={copy} />
          <DepartmentRow dept={kitchen} reverse copy={copy} />
        </div>

        <div className={cn(lp.skyBand, lp.section)}>
          <Platform copy={copy} />
        </div>

        <div className={cn(lp.whiteBand, lp.section)}>
          <Functions copy={copy.functions} />
        </div>

        <PhoneBand copy={copy.phone} />

        <div className={cn(lp.whiteBand, lp.section)}>
          <DepartmentRow dept={bar} reverse={false} copy={copy} />
          <DepartmentRow dept={people} reverse copy={copy} />
        </div>

        <div className={cn(lp.skyBand, lp.section)}>
          <Ai copy={copy.ai} />
        </div>

        <div className={cn(lp.skyToWhite, lp.section)}>
          <DepartmentRow dept={events} reverse={false} copy={copy} />
          <AccessSection
            copy={copy.access}
            form={<LandingAccessForm idPrefix="lp1" loading={copy.access.loading} />}
          />
        </div>

        <div className={cn(lp.toWhite, lp.section)}>
          <MarketingSection copy={copy} />
        </div>

        <VenueBand copy={copy} />

        <div className={cn(lp.mistBand, lp.section)}>
          <ChecksBand copy={copy.checks} />
        </div>

        <TalkBand
          copy={copy.talk}
          form={<LandingAccessForm idPrefix="lp2" loading={copy.access.loading} />}
        />

        <Closing copy={{ ...copy.closing, request: copy.request, demo: copy.demo }} />
      </main>
      <Footer
        copy={copy.footer}
        header={copy.header}
        legal={legal}
        year={new Date().getFullYear()}
        company={<CompanyDetails className="flex flex-col gap-1" />}
      />
      <Reveal />
    </div>
  );
}
