import { AppCard, type AppCardData } from "./app-card";
import styles from "./cards.module.css";

/** One slideshow card: a title, an optional cut-out photo and two app cards above it. */
export function FeatureCard({
  title,
  photo,
  cards,
  accent,
}: {
  title: string;
  photo?: string;
  cards: AppCardData[];
  accent: number;
}) {
  return (
    <article className={styles.feature} data-accent={accent} data-photo={photo ? "yes" : "no"}>
      <h3 className={styles.featureTitle}>{title}</h3>
      {photo ? (
        <span className={styles.circle}>
          {/* eslint-disable-next-line @next/next/no-img-element -- small static cut-outs, sized by CSS */}
          <img src={photo} alt="" className={styles.photo} loading="lazy" decoding="async" />
        </span>
      ) : null}
      <div className={styles.featureCards}>
        {cards.map((card, i) => (
          <AppCard key={card.title + i} card={card} className={styles.float} />
        ))}
      </div>
    </article>
  );
}
