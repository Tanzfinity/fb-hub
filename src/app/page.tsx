import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CompanyDetails } from "@/components/legal/company-details";
import { PropertiesTablet, TeamPhones } from "@/components/marketing/feature-screens";
import type { PhonesText, TabletText } from "@/components/marketing/feature-screens";
import { HeroPreview, type PreviewText } from "@/components/marketing/hero-preview";
import { MODULE_GROUPS } from "@/components/marketing/module-groups";
import { ModuleTabs } from "@/components/marketing/module-tabs";
import {
  ClosingCta,
  DemoButton,
  FactsCards,
  GettingStarted,
  RequestButton,
  SiteHeader,
  StartSmallPanel,
} from "@/components/marketing/sections";
import styles from "@/components/marketing/landing.module.css";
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

function Ticks({ items }: { items: string[] }) {
  return (
    <ul className={styles.ticks}>
      {items.map((text) => (
        <li key={text}>
          <span className={styles.tick} aria-hidden="true">
            <Check className="size-3.5" strokeWidth={2.4} />
          </span>
          <span>{text}</span>
        </li>
      ))}
    </ul>
  );
}

export default async function HomePage() {
  const t = await getTranslations("marketing");
  const tl = await getTranslations("legal");
  const tb = await getTranslations("brand");

  const points = (section: "managers" | "team") =>
    (["one", "two", "three"] as const).map((k) => t(`${section}.points.${k}`));
  const moduleGroups = MODULE_GROUPS.map((group) => ({
    id: group.id,
    label: t(`modules.groups.${group.id}`),
    items: group.modules.map((key) => ({
      title: t(`modules.items.${key}.title`),
      body: t(`modules.items.${key}.body`),
    })),
  }));

  return (
    <div className={styles.page}>
      <SiteHeader
        t={{
          label: t("nav.label"),
          product: t("nav.product"),
          modules: t("nav.modules"),
          integrations: t("nav.integrations"),
          gettingStarted: t("nav.gettingStarted"),
          signIn: t("nav.signIn"),
          demo: t("nav.demo"),
        }}
      />

      <main id="main" className="flex-1">
        <section aria-labelledby="hero-title" className={cn(styles.navy, styles.hero)}>
          <div className={styles.heroGlow} aria-hidden="true" />
          <div className={cn(styles.wrap, styles.heroGrid)}>
            <div className={styles.heroText}>
              <div className={styles.rule} aria-hidden="true" />
              <p className={cn(styles.heroEyebrow, styles.enter)}>{t("hero.eyebrow")}</p>
              <h1 id="hero-title" className={cn(styles.heroTitle, styles.enter, styles.enter1)}>
                {t("hero.title")}
              </h1>
              <p className={cn(styles.heroSubtitle, styles.enter, styles.enter2)}>
                {t("hero.subtitle")}
              </p>
              <div className={cn(styles.buttons, styles.enter, styles.enter3)}>
                <DemoButton label={t("hero.demoLive")} />
                <RequestButton label={t("hero.request")} />
              </div>
              <p className={cn(styles.heroNote, styles.enter, styles.enter4)}>
                {t("hero.noteDemo")}
              </p>
            </div>
            <div className={styles.heroDevice}>
              <HeroPreview t={t.raw("preview") as PreviewText} />
            </div>
          </div>
        </section>

        <FactsCards
          label={t("facts.label")}
          items={[
            { key: "devices", title: t("facts.devicesTitle"), body: t("facts.devicesBody") },
            { key: "offline", title: t("facts.offlineTitle"), body: t("facts.offlineBody") },
            { key: "private", title: t("facts.privateTitle"), body: t("facts.privateBody") },
          ]}
        />

        <section
          id="product"
          aria-labelledby="managers-title"
          className={cn(styles.wrap, styles.feature)}
        >
          <div className={styles.featureText}>
            <p className={cn(styles.label, styles.reveal)}>{t("managers.eyebrow")}</p>
            <h2 id="managers-title" className={cn(styles.h2, styles.reveal)}>
              {t("managers.title")}
            </h2>
            <p className={cn(styles.lead, styles.reveal)}>{t("managers.body")}</p>
            <Ticks items={points("managers")} />
          </div>
          <div className={cn(styles.featureTabletSlot, styles.reveal)}>
            <PropertiesTablet t={t.raw("tablet") as TabletText} />
          </div>
        </section>

        <section
          aria-labelledby="team-title"
          className={cn(styles.wrap, styles.feature, styles.featureReverse)}
        >
          <div className={cn(styles.featurePhonesSlot, styles.reveal)}>
            <TeamPhones t={t.raw("phones") as PhonesText} />
          </div>
          <div className={styles.featureText}>
            <p className={cn(styles.label, styles.reveal)}>{t("team.eyebrow")}</p>
            <h2 id="team-title" className={cn(styles.h2, styles.reveal)}>
              {t("team.title")}
            </h2>
            <p className={cn(styles.lead, styles.reveal)}>{t("team.body")}</p>
            <Ticks items={points("team")} />
          </div>
        </section>

        <section
          id="modules"
          aria-labelledby="modules-title"
          className={cn(styles.wrap, styles.modulesSection)}
        >
          <div className={styles.reveal}>
            <p className={styles.label}>{t("modules.kicker")}</p>
            <h2 id="modules-title" className={cn(styles.h2, styles.h2Narrow)}>
              {t("modules.title")}
            </h2>
          </div>
          <div className={styles.modulesBody}>
            <ModuleTabs groups={moduleGroups} ariaLabel={t("modules.kicker")} />
          </div>
          <StartSmallPanel
            title={t("startSmall.title")}
            body={t("startSmall.body")}
            switches={(["checklists", "rota", "foodSafety", "allergens", "stock"] as const).map(
              (k) => t(`startSmall.switches.${k}`),
            )}
          />
        </section>

        <section aria-labelledby="integrations-title" className={cn(styles.wrap, styles.spaced)}>
          <div className={cn(styles.card, styles.integrations)}>
            <div className={styles.integrationsText}>
              <h2 id="integrations-title">{t("integrations.title")}</h2>
              <p>{t("integrations.body")}</p>
            </div>
            <Button
              asChild
              variant="ghost"
              size="lg"
              className={cn(styles.lift, styles.outlineButton, "rounded-[10px]")}
            >
              <Link href="/integrations">{t("integrations.buttonSee")}</Link>
            </Button>
          </div>
        </section>

        <GettingStarted
          eyebrow={t("access.eyebrow")}
          title={t("access.title")}
          steps={(["demo", "request", "setup"] as const).map((k) => ({
            title: t(`access.steps.${k}.title`),
            body: t(`access.steps.${k}.body`),
          }))}
        />

        <ClosingCta
          title={t("cta.title")}
          body={t("cta.body")}
          demo={t("hero.demoLive")}
          request={t("hero.request")}
        />
      </main>

      <footer className={cn(styles.navy, styles.footer)}>
        <div className={cn(styles.wrap, styles.footerInner)}>
          <div className={styles.footerCompany}>
            <strong className={styles.footerName}>{tb("name")}</strong>
            <CompanyDetails className="flex flex-col gap-1" />
          </div>
          <nav aria-label={tl("footerNav")} className={styles.footerLinks}>
            <ul>
              {footerLinks.map(([key, href]) => (
                <li key={key}>
                  <Link href={href}>{tl(`footerLinks.${key}`)}</Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className={styles.footerSmall}>
            <p>{t("disclaimer")}</p>
            <p>{t("footer", { year: new Date().getFullYear() })}</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
