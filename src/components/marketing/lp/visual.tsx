import { Check } from "lucide-react";

import { AppCard, type AppCardData } from "./app-card";
import styles from "./sections.module.css";

/** A cut-out photo inside a sunrise circle, with two app cards below the face. No glow or shadow. */
export function PhotoVisual({ photo, cards }: { photo: string; cards: AppCardData[] }) {
  return (
    <div className={styles.visual}>
      <span className={styles.ring} aria-hidden="true" />
      <span className={styles.circle}>
        {/* eslint-disable-next-line @next/next/no-img-element -- static cut-out, sized by CSS */}
        <img src={photo} alt="" className={styles.circlePhoto} loading="lazy" decoding="async" />
      </span>
      {cards[0] ? <AppCard card={cards[0]} className={styles.cardA} float={1} /> : null}
      {cards[1] ? <AppCard card={cards[1]} className={styles.cardB} float={2} /> : null}
    </div>
  );
}

export function Ticks({ items, onDark }: { items: string[]; onDark?: boolean }) {
  return (
    <ul className={onDark ? styles.ticksDark : styles.ticks}>
      {items.map((item) => (
        <li key={item}>
          <Check aria-hidden className={styles.tick} strokeWidth={2.6} />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}
