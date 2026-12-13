import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";

import type { AppCardData } from "./app-card";
import type { LandingCopy } from "./copy";
import lp from "./lp.module.css";
import styles from "./sections.module.css";
import { PhotoVisual, Ticks } from "./visual";

export function MarketingSection({ copy }: { copy: LandingCopy }) {
  const m = copy.marketing;
  return (
    <section
      id="marketing"
      aria-labelledby="marketing-title"
      className={cn(lp.wrap, styles.split, styles.reverse)}
    >
      <div className={styles.text} data-reveal>
        <p className={lp.chip}>{m.chip}</p>
        <h2 id="marketing-title" className={cn(lp.title, styles.marketingTitle)}>
          {m.title}
        </h2>
        <p className={styles.leadStrong}>{m.body}</p>
        <Ticks items={m.points} />
        <div className={styles.ctas}>
          <Link href="/request-access" className={cn(lp.btn, lp.btnPrimary)}>
            {m.join}
          </Link>
          <Link href="/request-access" className={cn(lp.btn, styles.outline)}>
            {m.tell}
          </Link>
        </div>
        <p className={styles.note}>{m.note}</p>
      </div>
      <PhotoVisual
        photo="/marketing/people/cook.webp"
        cards={[copy.cards.quietDays as AppCardData, copy.cards.campaign as AppCardData]}
      />
    </section>
  );
}
