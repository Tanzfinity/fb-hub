import { Sparkles } from "lucide-react";

import { cn } from "@/lib/utils";

import type { LandingCopy } from "./copy";
import { ICONS } from "./icons";
import lp from "./lp.module.css";
import styles from "./sections.module.css";

const DOTS = [styles.dotRed, styles.dotAmber, styles.dotGreen];

export function Ai({ copy }: { copy: LandingCopy["ai"] }) {
  const panel = copy.panel;
  return (
    <section id="ai" aria-labelledby="ai-title" className={lp.wrap}>
      <div className={styles.aiGrid}>
        <div data-reveal>
          <p className={lp.chip}>{copy.chip}</p>
          <h2 id="ai-title" className={cn(lp.title, styles.aiTitle)}>
            {copy.titleA}
            <span className={styles.gradientWord}>{copy.titleB}</span>
          </h2>
          <p className={styles.aiBody}>{copy.body}</p>
          <ol className={styles.steps}>
            {copy.steps.map((step, i) => (
              <li key={step.title}>
                <span className={styles.stepNo} aria-hidden="true">
                  {i + 1}
                </span>
                <span>
                  <strong>{step.title}</strong>
                  <span className={styles.stepBody}>{step.body}</span>
                </span>
              </li>
            ))}
          </ol>
          <p className={styles.inCharge}>{copy.inCharge}</p>
        </div>
        <figure className={styles.panelWrap} data-reveal>
          <div className={styles.panel} aria-hidden="true">
            <div className={styles.panelHead}>
              <span className={styles.panelIcon}>
                <Sparkles className="size-4" />
              </span>
              <span>
                <strong>{panel.title}</strong>
                <span className={styles.panelWhere}>{panel.where}</span>
              </span>
              <span className={styles.panelChip}>{copy.chip}</span>
            </div>
            <div className={styles.panelBody}>
              <p className={styles.question}>{panel.question}</p>
              <div className={styles.answer}>
                <p className={styles.answerTitle}>{panel.answerTitle}</p>
                <ul>
                  {panel.answers.map((a, i) => (
                    <li key={a}>
                      <span className={cn(styles.answerDot, DOTS[i % 3])} />
                      {a}
                    </li>
                  ))}
                </ul>
                <div className={styles.answerButtons}>
                  <span className={styles.fakePrimary}>{panel.openChecks}</span>
                  <span className={styles.fakeSecondary}>{panel.reviewHoliday}</span>
                </div>
              </div>
              <p className={styles.askBox}>{panel.ask}</p>
            </div>
          </div>
          <figcaption className={styles.panelNote}>{panel.note}</figcaption>
        </figure>
      </div>
      <ul className={styles.aiCards}>
        {copy.features.map((f) => {
          const Icon = ICONS[f.icon];
          return (
            <li key={f.title} data-ai-card className={cn(lp.card, styles.aiCard)} data-reveal>
              <span className={styles.aiIcon} aria-hidden="true">
                {Icon ? <Icon className="size-5" /> : null}
              </span>
              <h3 className={styles.aiCardTitle}>{f.title}</h3>
              <p className={styles.body}>{f.body}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
