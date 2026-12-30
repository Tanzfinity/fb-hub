import { cn } from "@/lib/utils";

import { AppCard, type AppCardData } from "./app-card";
import type { LandingCopy } from "./copy";
import lp from "./lp.module.css";
import styles from "./sections.module.css";
import { Ticks } from "./visual";
import Link from "@/components/ui/link";

export function VenueBand({ copy }: { copy: LandingCopy }) {
  return (
    <section aria-labelledby="venue-title" className={styles.venue}>
      <div className={cn(lp.wrap, styles.venueGrid)}>
        <div data-reveal>
          <h2 id="venue-title" className={cn(lp.title, styles.onDarkTitle)}>
            {copy.venue.title}
          </h2>
          <Ticks items={copy.venue.points} onDark />
          <div className={styles.ctas}>
            <Link href="/request-access" className={cn(lp.btn, styles.whiteBtn)}>
              {copy.request}
            </Link>
            <Link href="/request-access?for=demo" className={cn(lp.btn, styles.ghostBtn)}>
              {copy.demo}
            </Link>
          </div>
        </div>
        <div className={styles.venueVisual}>
          <span className={cn(styles.circle, styles.venueCircle)}>
            {/* eslint-disable-next-line @next/next/no-img-element -- static cut-out, sized by CSS */}
            <img
              src="/marketing/people/woman2.webp"
              alt=""
              className={styles.circlePhoto}
              loading="lazy"
              decoding="async"
            />
          </span>
          <AppCard card={copy.cards.waiting2 as AppCardData} className={styles.venueA} float={1} />
          <AppCard card={copy.cards.whoIn as AppCardData} className={styles.venueB} float={2} />
          <AppCard card={copy.cards.temps2 as AppCardData} className={styles.venueC} />
        </div>
      </div>
    </section>
  );
}
