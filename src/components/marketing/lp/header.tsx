import { Lock } from "lucide-react";
import Link from "@/components/ui/link";

import { Logo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";

import type { LandingCopy } from "./copy";
import styles from "./header.module.css";
import lp from "./lp.module.css";
import { MenuButton } from "./menu-button";

const FEATURE_LINKS = [
  ["features", "#features"],
  ["platform", "#platform"],
  ["functions", "#functions"],
  ["ai", "#ai"],
] as const;

export function Header({ copy }: { copy: LandingCopy["header"] }) {
  const features = FEATURE_LINKS.map(([key, href]) => (
    <a key={key} href={href} className={styles.panelLink}>
      {copy.featureLinks[key]}
    </a>
  ));
  const who = Object.entries(copy.whoLinks).map(([id, label]) => (
    <a key={id} href={`#${id}`} className={styles.panelLink}>
      {label}
    </a>
  ));

  return (
    <header className={styles.header}>
      <div className={styles.topBar}>
        <div className={cn(lp.wrap, styles.topInner)}>
          <Link href="/help" className={styles.topLink}>
            {copy.helpCentre}
          </Link>
          <Link href="/sign-in" className={styles.signIn}>
            <Lock aria-hidden className="size-3.5" />
            {copy.signIn}
          </Link>
        </div>
      </div>
      <div className={cn(lp.wrap, styles.bar)}>
        <Link href="/" className={styles.logo}>
          <Logo />
        </Link>
        <nav aria-label={copy.label} className={styles.nav}>
          <MenuButton kind="dropdown" label={copy.features}>
            {features}
          </MenuButton>
          <MenuButton kind="dropdown" label={copy.whoFor}>
            {who}
          </MenuButton>
          <Link href="/integrations" className={styles.navLink}>
            {copy.integrations}
          </Link>
          <Link href="/help" className={styles.navLink}>
            {copy.help}
          </Link>
        </nav>
        <div className={styles.actions}>
          <Link href="/demo?start=1" className={styles.demo}>
            {copy.demo}
          </Link>
          <Link href="/request-access" className={cn(lp.btn, lp.btnPrimary, styles.request)}>
            {copy.request}
          </Link>
        </div>
        <MenuButton kind="phone" label={copy.menu} closeLabel={copy.close}>
          <p className={styles.phoneHeading}>{copy.features}</p>
          {features}
          <p className={styles.phoneHeading}>{copy.whoFor}</p>
          {who}
          <p className={styles.phoneHeading}>{copy.help}</p>
          <Link href="/integrations" className={styles.panelLink}>
            {copy.integrations}
          </Link>
          <Link href="/help" className={styles.panelLink}>
            {copy.helpCentre}
          </Link>
          <div className={styles.phoneActions}>
            <Link href="/request-access" className={cn(lp.btn, lp.btnPrimary)}>
              {copy.request}
            </Link>
            <Link href="/demo?start=1" className={cn(lp.btn, lp.btnSecondary)}>
              {copy.demo}
            </Link>
          </div>
        </MenuButton>
      </div>
    </header>
  );
}
