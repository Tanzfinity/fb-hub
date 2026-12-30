import { Plus, Smartphone, UserRound } from "lucide-react";
import Link from "@/components/ui/link";

import { cn } from "@/lib/utils";

import type { AppCardData } from "./app-card";
import type { LandingCopy } from "./copy";
import styles from "./hero.module.css";
import lp from "./lp.module.css";
import { PhotoVisual } from "./visual";

/** The hero's right-hand picture on wide screens: an existing cut-out photo and two app cards. */
const HERO_PHOTO = "/marketing/people/laptop.webp";

export function Hero({ copy, cards }: { copy: LandingCopy["hero"]; cards: AppCardData[] }) {
  const points = [
    { key: "devices", icon: Smartphone, text: copy.points.devices },
    { key: "roles", icon: UserRound, text: copy.points.roles },
    { key: "hardware", icon: Plus, text: copy.points.hardware },
  ];
  return (
    <section aria-labelledby="hero-title" className={cn(lp.sunriseBand, styles.hero)}>
      <div className={cn(lp.wrap, styles.grid)}>
        <div className={styles.text}>
          <h1 id="hero-title" className={styles.title}>
            <span className={styles.plum}>{copy.a}</span>
            {copy.sep1}
            <span className={styles.plum}>{copy.b}</span>
            {copy.sep2}
            <span className={styles.plum}>{copy.c}</span>
            {copy.end}
          </h1>
          <p className={styles.kicker}>{copy.kicker}</p>
          <p className={cn(lp.lead, styles.body)}>{copy.body}</p>
          <div className={styles.buttons}>
            <Link href="/request-access" className={cn(lp.btn, lp.btnPrimary)}>
              {copy.request}
            </Link>
            <Link href="/request-access?for=demo" className={cn(lp.btn, styles.outline)}>
              {copy.demo}
            </Link>
          </div>
          <ul className={styles.points}>
            {points.map(({ key, icon: Icon, text }) => (
              <li key={key}>
                <span className={styles.pointIcon} aria-hidden="true">
                  <Icon className="size-4" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <div className={styles.visual}>
          <PhotoVisual photo={HERO_PHOTO} cards={cards} />
        </div>
      </div>
    </section>
  );
}
