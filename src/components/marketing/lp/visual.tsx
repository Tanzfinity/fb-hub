import { Check } from "lucide-react";

import { AppCard, type AppCardData } from "./app-card";
import styles from "./sections.module.css";

/** A cut-out photo on a blue disc with two app cards floating beside it. No glow or shadow. */
export function PhotoVisual({ photo, cards }: { photo: string; cards: AppCardData[] }) {
  return (
    <div className={styles.visual}>
      <span className={styles.ring} aria-hidden="true" />
      <span className={styles.disc} aria-hidden="true" />
      {/* eslint-disable-next-line @next/next/no-img-element -- static cut-out, sized by CSS */}
      <img src={photo} alt="" className={styles.photo} loading="lazy" decoding="async" />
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
