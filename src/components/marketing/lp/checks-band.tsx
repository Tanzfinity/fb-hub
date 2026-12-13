import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";

import type { LandingCopy } from "./copy";
import lp from "./lp.module.css";
import styles from "./sections.module.css";

export function ChecksBand({ copy }: { copy: LandingCopy["checks"] }) {
  return (
    <section aria-labelledby="checks-title" className={cn(lp.wrap, styles.checksGrid)}>
      <div data-reveal>
        <h2 id="checks-title" className={cn(lp.title, styles.checksTitle)}>
          {copy.titleA} {copy.titleB}
        </h2>
        <p className={styles.checksLead}>{copy.lead}</p>
        <Link href="/help" className={cn(lp.btn, styles.outline)}>
          {copy.link}
        </Link>
        <p className={styles.note}>{copy.disclaimer}</p>
      </div>
      <ul className={styles.checkCards}>
        {copy.items.map((item) => (
          <li key={item.title} className={cn(lp.card, styles.checkCard)} data-reveal>
            <h3 className={styles.checkTitle}>{item.title}</h3>
            <p className={styles.body}>{item.body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
