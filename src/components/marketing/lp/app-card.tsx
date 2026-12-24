import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

import styles from "./cards.module.css";

/** A small card drawn like a Taventra screen (examples only, no live data). */
export type AppCardData = {
  title: string;
  rows?: { label: string; value: string; tone?: string }[];
  bars?: { label: string; pct: number; tone: string }[];
  people?: { initials: string; name: string; status: string; tone: string }[];
};

const AVATARS = [styles.av0, styles.av1, styles.av2];

export function AppCard({
  card,
  className,
  float,
}: {
  card: AppCardData;
  className?: string;
  /** Drift gently for a few seconds (1 or 2 staggers the start). */
  float?: 1 | 2;
}) {
  return (
    <div className={cn(styles.appCard, className)} data-float={float}>
      <p className={styles.appTitle}>{card.title}</p>
      {card.people?.map((p, i) => (
        <div key={p.initials} className={styles.person}>
          <span className={cn(styles.avatar, AVATARS[i % AVATARS.length])}>{p.initials}</span>
          <span className={styles.personName}>{p.name}</span>
          <span className={p.tone === "ok" ? styles.ok : styles.value}>{p.status}</span>
        </div>
      ))}
      {card.bars?.map((b) => (
        <div key={b.label} className={styles.bar}>
          <span className={styles.barLabel}>{b.label}</span>
          <span className={styles.track}>
            <span
              className={
                b.tone === "blue"
                  ? styles.fillPlum
                  : b.tone === "amber"
                    ? styles.fillAmber
                    : styles.fillRose
              }
              style={{ width: `${b.pct}%` }}
            />
          </span>
        </div>
      ))}
      {card.rows?.map((r) => (
        <div key={r.label} className={styles.row}>
          <span>{r.label}</span>
          <span className={styles.value}>
            {r.value}
            {r.tone === "ok" ? (
              <span className={styles.okIcon} aria-hidden="true">
                <Check className="size-2.5" strokeWidth={3.5} />
              </span>
            ) : null}
            {r.tone === "warn" ? (
              <span className={styles.warnIcon} aria-hidden="true">
                !
              </span>
            ) : null}
          </span>
        </div>
      ))}
    </div>
  );
}
