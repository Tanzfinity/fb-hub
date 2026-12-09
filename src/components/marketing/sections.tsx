import Link from "@/components/ui/link";
import { MonitorSmartphone, ShieldCheck, WifiOff, type LucideIcon } from "lucide-react";

import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import styles from "./landing.module.css";

/** Already-translated strings for the header (`marketing.nav`). */
export type HeaderText = {
  label: string;
  product: string;
  modules: string;
  integrations: string;
  gettingStarted: string;
  signIn: string;
  demo: string;
};

/** Primary call to action: teal, with a soft glow and a small lift on hover. */
export function DemoButton({ label, size = "lg" }: { label: string; size?: "sm" | "lg" }) {
  return (
    <Button
      asChild
      variant="accent"
      size={size}
      className={cn(
        styles.lift,
        styles.accentButton,
        size === "lg" ? "rounded-[10px]" : styles.compactButton,
      )}
    >
      <Link href="/demo?start=1">{label}</Link>
    </Button>
  );
}

/** Secondary call to action on a navy surface. */
export function RequestButton({ label }: { label: string }) {
  return (
    <Button asChild variant="inverse" size="lg" className={cn(styles.lift, "rounded-[10px]")}>
      <Link href="/request-access">{label}</Link>
    </Button>
  );
}

/** Site header, drawn over the top of the navy hero band. Links fold away below 900 px. */
export function SiteHeader({ t }: { t: HeaderText }) {
  return (
    <header className={cn(styles.wrap, styles.header)}>
      <Logo tone="onDark" className={cn(styles.brand, "shrink-0")} />
      <nav aria-label={t.label} className={styles.headerNav}>
        <a href="#product">{t.product}</a>
        <a href="#modules">{t.modules}</a>
        <Link href="/integrations">{t.integrations}</Link>
        <a href="#getting-started">{t.gettingStarted}</a>
      </nav>
      <div className={styles.headerActions}>
        <Link href="/sign-in" className={styles.signIn}>
          {t.signIn}
        </Link>
        <DemoButton label={t.demo} size="sm" />
      </div>
    </header>
  );
}

const FACT_ICONS: Record<"devices" | "offline" | "private", LucideIcon> = {
  devices: MonitorSmartphone,
  offline: WifiOff,
  private: ShieldCheck,
};

/** The three facts as white cards overlapping the bottom of the hero band. */
export function FactsCards({
  label,
  items,
}: {
  label: string;
  items: { key: keyof typeof FACT_ICONS; title: string; body: string }[];
}) {
  return (
    <section aria-label={label} className={styles.wrap}>
      <ul className={styles.facts}>
        {items.map(({ key, title, body }) => {
          const Icon = FACT_ICONS[key];
          return (
            <li key={key} className={cn(styles.card, styles.fact)}>
              <span className={styles.factIcon}>
                <Icon className="size-[22px]" strokeWidth={1.8} aria-hidden />
              </span>
              <div>
                <strong className={styles.factTitle}>{title}</strong>
                <span className={styles.factBody}>{body}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** "Start small" navy panel; the switches only illustrate the idea, so they are hidden from assistive technology. */
export function StartSmallPanel({
  title,
  body,
  switches,
}: {
  title: string;
  body: string;
  switches: string[];
}) {
  return (
    <div className={cn(styles.navy, styles.startSmall)}>
      <div className={styles.startSmallText}>
        <h3 className={styles.reveal}>{title}</h3>
        <p className={styles.reveal}>{body}</p>
      </div>
      <div className={styles.switches} aria-hidden="true">
        {switches.map((name) => (
          <div key={name} className={styles.switchRow}>
            <span>{name}</span>
            <span className={styles.toggle} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** "How to get started": three numbered steps. */
export function GettingStarted({
  eyebrow,
  title,
  steps,
}: {
  eyebrow: string;
  title: string;
  steps: { title: string; body: string }[];
}) {
  return (
    <section
      id="getting-started"
      aria-labelledby="getting-started-title"
      className={cn(styles.wrap, styles.spaced)}
    >
      <p className={cn(styles.label, styles.reveal)}>{eyebrow}</p>
      <h2 id="getting-started-title" className={cn(styles.h2, styles.reveal)}>
        {title}
      </h2>
      <ol className={styles.steps}>
        {steps.map((step, index) => (
          <li key={step.title} className={cn(styles.step, styles.reveal)}>
            <span className={styles.stepNum} aria-hidden="true">
              {index + 1}
            </span>
            <h3>{step.title}</h3>
            <p>{step.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Closing call to action on navy. */
export function ClosingCta({
  title,
  body,
  demo,
  request,
}: {
  title: string;
  body: string;
  demo: string;
  request: string;
}) {
  return (
    <section aria-labelledby="cta-title" className={cn(styles.wrap, styles.ctaSection)}>
      <div className={cn(styles.navy, styles.cta)}>
        <div className={styles.ctaGlow} aria-hidden="true" />
        <div className={styles.ctaInner}>
          <div className={styles.rule} aria-hidden="true" />
          <h2 id="cta-title" className={styles.reveal}>
            {title}
          </h2>
          <p className={styles.reveal}>{body}</p>
          <div className={styles.buttons}>
            <DemoButton label={demo} />
            <RequestButton label={request} />
          </div>
        </div>
      </div>
    </section>
  );
}
