import { CircleCheck } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import type { LandingCopy } from "./copy";
import lp from "./lp.module.css";
import styles from "./sections.module.css";

/** The plum "Talk to us" band with the second request-access form. */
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

/**
 * "See Taventra in action" (owner, 22/12/2026): one sheet in two halves. On the left, six things a
 * venue can do, each beside the result it leaves in the app; on the right, the first form.
 */
export function AccessSection({ copy, form }: { copy: LandingCopy["access"]; form: ReactNode }) {
  return (
    <section id="request" aria-labelledby="access-title" className={lp.wrap}>
      <div className={styles.sheet}>
        <div className={styles.sheetText}>
          <h2 id="access-title" className={lp.title}>
            {copy.title}
          </h2>
          <p className={styles.sheetLead}>{copy.body}</p>
          <ul className={styles.results}>
            {copy.tiles.map((t) => (
              <li key={t.label} className={styles.result}>
                <span className={styles.resultLabel}>{t.label}</span>
                <span className={styles.resultChip}>{t.result}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className={styles.sheetForm}>{form}</div>
      </div>
    </section>
  );
}
