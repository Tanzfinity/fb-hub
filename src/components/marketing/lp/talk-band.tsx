import { CircleCheck } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import type { LandingCopy } from "./copy";
import lp from "./lp.module.css";
import styles from "./sections.module.css";

/** The blue "Talk to us" band with the second request-access form. */
export function TalkBand({ copy, form }: { copy: LandingCopy["talk"]; form: ReactNode }) {
  return (
    <section id="talk" aria-labelledby="talk-title" className={styles.talk}>
      <div className={cn(lp.wrap, styles.talkGrid)}>
        <div>
          <p className={styles.talkChip}>{copy.chip}</p>
          <h2 id="talk-title" className={cn(lp.title, styles.onDarkTitle)}>
            {copy.title}
          </h2>
          <p className={styles.talkBody}>{copy.body}</p>
          <ul className={styles.talkPoints}>
            {copy.points.map((p) => (
              <li key={p}>
                <CircleCheck aria-hidden className="size-5" />
                {p}
              </li>
            ))}
          </ul>
          <h3 className={styles.howTitle}>{copy.howTitle}</h3>
          <ol className={styles.how}>
            {copy.steps.map((s, i) => (
              <li key={s.title}>
                <span className={styles.howNo} aria-hidden="true">
                  {i + 1}
                </span>
                <span>
                  <strong>{s.title}</strong>
                  <span className={styles.howBody}>{s.body}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
        <div className={styles.formSlot}>{form}</div>
      </div>
    </section>
  );
}

/** "See Taventra in action": six things a venue can try, beside the first form. */
export function AccessSection({ copy, form }: { copy: LandingCopy["access"]; form: ReactNode }) {
  return (
    <section id="request" aria-labelledby="access-title" className={lp.wrap}>
      <div className={styles.accessBox}>
        <div className={styles.accessText}>
          <h2 id="access-title" className={styles.accessTitle}>
            {copy.title}
          </h2>
          <p className={styles.body}>{copy.body}</p>
          <ul className={styles.tiles}>
            {copy.tiles.map((t) => (
              <li key={t} className={styles.tile}>
                {t}
              </li>
            ))}
          </ul>
        </div>
        <div className={styles.formSlot}>{form}</div>
      </div>
    </section>
  );
}
